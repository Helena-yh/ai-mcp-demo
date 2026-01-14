import { McpHttpClient } from '../infra/mcp/McpHttpClient';
import { CalendarBridge } from '../infra/calendar/CalendarBridge';
import { ReminderBridge } from '../infra/reminder/ReminderBridge';
import { MailMessage, MeetingInfo } from '../domain/mail/MailTypes';

export type AssistantDecision = 'accept' | 'decline' | 'reschedule' | 'none';

export interface AssistantLogEntry {
  ts: number;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface AssistantRunResult {
  decision: AssistantDecision;
  mailId?: string;
  eventId?: string;
  replySent: boolean;
  summary?: string;
  message: string;
}

interface PermissionRequestResult {
  authResults?: number[];
}

interface AccessTokenManagerApi {
  requestPermissionsFromUser?: (
    context: object,
    permissions: string[],
    cb: (res: PermissionRequestResult) => void
  ) => void;
}

interface AbilityAccessCtrlApi {
  createAtManager?: () => AccessTokenManagerApi;
}

// 避免 SDK 类型声明缺失导致的 “cannot find module”
declare function requireNapi(moduleName: string): unknown;
const abilityAccessCtrl = requireNapi('abilityAccessCtrl') as AbilityAccessCtrlApi;

interface ClassificationWithMeeting {
  category: string;
  meeting?: MeetingInfo;
  summary?: string;
  actions?: { type: string; label: string; body?: string }[];
}

interface SummaryResult {
  summary: string;
  decisionPoints: string[];
}

export class MailAssistantOrchestrator {
  private static readonly STEP_TIMEOUT_MS: number = 20000;
  private static readonly MAX_BULK_UNREAD: number = 20;

  constructor(
    private mcp: McpHttpClient,
    private calendar: CalendarBridge,
    private reminder: ReminderBridge
  ) {
  }

  async run(commandText: string, uiContext: object, onLog: (e: AssistantLogEntry) => void): Promise<AssistantRunResult> {
    const cmd = String(commandText || '').trim();
    if (!cmd) return { decision: 'none', replySent: false, message: '请输入或语音输入指令。' };

    const desired = this.parseDecision(cmd);
    onLog(this.log('info', `识别意图：${desired}`));

    onLog(this.log('info', '拉取未读邮件…'));
    const bulkMode = this.isBulkUnreadCommand(cmd);
    const fetchArgs: Record<string, unknown> = bulkMode
      ? { limit: MailAssistantOrchestrator.MAX_BULK_UNREAD, newestFirst: true }
      : { limit: 1, newestFirst: true };
    if (bulkMode) {
      onLog(this.log('info', `批量模式：最多处理 ${MailAssistantOrchestrator.MAX_BULK_UNREAD} 封未读（可在代码中调整上限）`));
      if (desired === 'none') {
        onLog(this.log('warn', '未明确“接受/拒绝/改期”，将仅生成摘要，不自动回复/写入日历。'));
      }
    }
    const mails = await this.mcp.callTool<MailMessage[]>('mail.fetch_unread', fetchArgs);
    if (!mails || mails.length === 0) return { decision: 'none', replySent: false, message: '没有未读邮件。' };

    // 单封：兼容原行为（未指定意图时默认 accept）；批量：未指定意图时默认仅摘要，避免误发/误写日历
    const defaultDecision: AssistantDecision = bulkMode ? 'none' : 'accept';
    const effectiveDecision: AssistantDecision = desired === 'none' ? defaultDecision : desired;

    let ensuredCalendarPermission = false;
    let processed = 0;
    let replied = 0;
    let events = 0;
    const summaries: string[] = [];

    for (let i = 0; i < mails.length; i++) {
      const mail = mails[i];
      processed += 1;
      onLog(this.log('info', bulkMode ? `处理第 ${i + 1}/${mails.length} 封：${mail.subject || '(无主题)'}` : `选中邮件：${mail.subject || '(无主题)'}`));

      onLog(this.log('info', '调用 NLP 分类…'));
      const cls = await this.mcp.callTool<ClassificationWithMeeting>('nlp.classify', { mail });

      const summaryText = await this.ensureSummary(mail, cls.summary, onLog);
      if (summaryText) {
        summaries.push(`【${mail.subject || '(无主题)'}】\n${summaryText}`);
        onLog(this.log('info', `摘要：${summaryText}`));
      }

      // 非会议 or 解析不到时间：仅摘要
      if (cls.category !== 'meeting' || !cls.meeting || !cls.meeting.startTime) {
        if (!bulkMode) {
          return {
            decision: 'none',
            mailId: mail.id,
            replySent: false,
            summary: summaryText,
            message: cls.category !== 'meeting'
              ? '该邮件非会议邀请，仅展示摘要。'
              : '未解析到会议时间（可能是中文日期格式/模型输出非ISO），仅展示摘要。'
          };
        }
        continue;
      }

      // 批量且未明确意图：避免自动回复/写日历
      if (bulkMode && effectiveDecision === 'none') continue;

      const meeting = cls.meeting;

      if (effectiveDecision === 'decline') {
        const body = this.pickActionBody(cls.actions, '无法出席') || '抱歉我无法出席，本次时间不便。';
        onLog(this.log('info', '发送拒绝邮件…'));
        const ok = await this.sendReply(mail, body);
        if (ok) replied += 1;
        if (!bulkMode) {
          return { decision: 'decline', mailId: mail.id, replySent: ok, summary: summaryText, message: ok ? '已拒绝并发送回复。' : '回复发送失败。' };
        }
        continue;
      }

      if (effectiveDecision === 'reschedule') {
        const body = this.pickActionBody(cls.actions, '改期') || '我在该时段可能不方便，是否可以改期？';
        onLog(this.log('info', '发送改期沟通邮件…'));
        const ok = await this.sendReply(mail, body);
        if (ok) replied += 1;
        if (!bulkMode) {
          return { decision: 'reschedule', mailId: mail.id, replySent: ok, summary: summaryText, message: ok ? '已发送改期沟通邮件（未写入日历）。' : '回复发送失败。' };
        }
        continue;
      }

      // accept：需要日历权限与写入日历
      if (!ensuredCalendarPermission) {
        onLog(this.log('info', '申请日历权限…'));
        onLog(this.log('info', '申请日历权限：开始'));
        await this.withTimeout(
          this.ensurePermissions(uiContext, ['ohos.permission.READ_CALENDAR', 'ohos.permission.WRITE_CALENDAR']),
          MailAssistantOrchestrator.STEP_TIMEOUT_MS,
          () => '申请日历权限超时：请检查是否弹出了系统授权弹窗，或传入的 context 不是 UIAbilityContext'
        );
        onLog(this.log('info', '申请日历权限：完成'));
        ensuredCalendarPermission = true;
      }

      const acceptBody = this.pickActionBody(cls.actions, '确认参加') || '我确认参加，谢谢邀请。';
      onLog(this.log('info', '写入系统日历…'));
      const eventId = await this.withTimeout(
        this.calendar.createEvent(meeting, uiContext),
        MailAssistantOrchestrator.STEP_TIMEOUT_MS,
        () => '写入系统日历超时：多半卡在 getCalendar/addEvent（请看后续错误信息/设备日志）；也可能是 uiContext 不是 UIAbilityContext'
      );
      events += 1;
      await this.reminder.bindReminder(eventId, [{ type: 'time', offsetMinutes: 15, note: meeting.title }]);

      onLog(this.log('info', '发送确认参加邮件…'));
      const ok = await this.sendReply(mail, acceptBody);
      if (ok) replied += 1;
      if (!bulkMode) {
        const msg = ok ? '已确认参加：写入日历并发送回复。' : '已写入日历，但邮件发送失败。';
        return { decision: 'accept', mailId: mail.id, eventId, replySent: ok, summary: summaryText, message: msg };
      }
    }

    // 批量模式汇总
    const summaryAll = summaries.length ? summaries.join('\n\n---\n\n') : '';
    const msg = effectiveDecision === 'none'
      ? `已处理 ${processed} 封未读：仅生成摘要（未自动回复/写入日历）。`
      : `已处理 ${processed} 封未读：已回复 ${replied} 封，写入日历 ${events} 条。`;
    return { decision: effectiveDecision, replySent: replied > 0, summary: summaryAll, message: msg };
  }

  private log(level: 'info' | 'warn' | 'error', message: string): AssistantLogEntry {
    return { ts: Date.now(), level, message };
  }

  private parseDecision(text: string): AssistantDecision {
    const t = text.toLowerCase();
    if (['拒绝', '不参加', '无法参加', '不出席', '谢绝', 'decline'].some(k => t.includes(k))) return 'decline';
    if (['改期', '冲突', '换个时间', '调整时间', 'reschedule'].some(k => t.includes(k))) return 'reschedule';
    if (['接受', '参加', '确认参加', 'accept', 'join', 'attend'].some(k => t.includes(k))) return 'accept';
    return 'accept';
  }

  private isBulkUnreadCommand(text: string): boolean {
    const t = String(text || '').toLowerCase();
    // 中文：全部/所有/每一封 + 未读；英文：all unread
    const hasUnread = ['未读', 'unread'].some(k => t.includes(k));
    const hasAll = ['全部', '所有', '每一', '所有的', 'all'].some(k => t.includes(k));
    return hasUnread && hasAll;
  }

  private pickActionBody(actions: { type: string; label: string; body?: string }[] | undefined, label: string): string {
    if (!actions || actions.length === 0) return '';
    const found = actions.find(a => a && a.label === label);
    return typeof found?.body === 'string' ? found.body : '';
  }

  private async sendReply(mail: MailMessage, body: string): Promise<boolean> {
    const res = await this.mcp.callTool<{ ok: boolean }>('mail.send_reply', { mail, body });
    return Boolean(res && (res as object)['ok'] === true);
  }

  private async ensureSummary(mail: MailMessage, existing: string | undefined, onLog: (e: AssistantLogEntry) => void): Promise<string> {
    const s = typeof existing === 'string' ? existing.trim() : '';
    if (s) return s;
    try {
      onLog(this.log('info', '调用 NLP 摘要…'));
      const res = await this.mcp.callTool<SummaryResult>('nlp.summary', { mail });
      return res?.summary ? String(res.summary).trim() : '';
    } catch (err) {
      return '';
    }
  }

  private async ensurePermissions(context: object, permissions: string[]): Promise<void> {
    const atManager = abilityAccessCtrl?.createAtManager?.();
    if (!atManager?.requestPermissionsFromUser) return;
    const res = await new Promise<PermissionRequestResult>((resolve, reject) => {
      try {
        atManager.requestPermissionsFromUser!(context, permissions, (r: PermissionRequestResult) => resolve(r));
      } catch (e) {
        reject(e as Error);
      }
    });
    const denied = (res?.authResults ?? []).some(v => v !== 0);
    if (denied) throw new Error('permission denied');
  }

  private async withTimeout<T>(p: Promise<T>, timeoutMs: number, timeoutMessage: () => string): Promise<T> {
    return await new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(timeoutMessage())), timeoutMs);
      p.then((v: T) => {
        clearTimeout(t);
        resolve(v);
      }).catch((e: unknown) => {
        clearTimeout(t);
        reject(e as Error);
      });
    });
  }
}

