import promptAction from '@ohos.promptAction';
import * as abilityAccessCtrl from '@ohos.abilityAccessCtrl';
import { McpHttpClient } from '../infra/mcp/McpHttpClient';
import { CalendarBridge } from '../infra/calendar/CalendarBridge';
import { ReminderBridge } from '../infra/reminder/ReminderBridge';
import { MailAssistantOrchestrator, AssistantLogEntry, AssistantRunResult } from '../orchestrator/MailAssistantOrchestrator';

interface UiContextLike {
  getHostContext(): object;
}

interface HasUiContext {
  getUIContext(): UiContextLike;
}

@Entry
@Component
struct Index {
  @State commandText: string = '';
  @State running: boolean = false;
  @State logs: AssistantLogEntry[] = [];
  @State resultText: string = '';
  @State summaryText: string = '';

  private orchestrator: MailAssistantOrchestrator = new MailAssistantOrchestrator(
    new McpHttpClient(),
    new CalendarBridge(),
    new ReminderBridge()
  );

  private abilityContext(): object {
    // Calendar/permission 相关 API 需要 UIAbilityContext；使用官方 demo 同款的 host context
    // 这里用类型断言避免部分工程的 ArkTS 类型声明不完整导致的编译报错
    const uiContext = (this as object as HasUiContext).getUIContext();
    return uiContext.getHostContext();
  }

  private appendLog(e: AssistantLogEntry) {
    this.logs = this.logs.concat([e]);
  }

  private async runOnce() {
    if (this.running) return;
    this.running = true;
    this.resultText = '';
    this.summaryText = '';
    this.logs = [];
    try {
      const res: AssistantRunResult = await this.orchestrator.run(this.commandText, this.abilityContext(), (e: AssistantLogEntry) => {
        this.appendLog(e);
      });
      this.resultText = res.message;
      this.summaryText = res.summary ?? '';
    } catch (err) {
      const msg = err?.message ? String(err.message) : String(err);
      this.appendLog({ ts: Date.now(), level: 'error', message: msg });
      this.resultText = `失败：${msg}`;
    } finally {
      this.running = false;
    }
  }

  private async ensureMicrophonePermission(): Promise<boolean> {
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
    const accessCtrl: AbilityAccessCtrlApi = abilityAccessCtrl as AbilityAccessCtrlApi;
    const atManager = accessCtrl?.createAtManager?.();
    if (!atManager?.requestPermissionsFromUser) {
      return true;
    }
    const res = await new Promise<PermissionRequestResult>((resolve) => {
      atManager.requestPermissionsFromUser!(this.abilityContext(), ['ohos.permission.MICROPHONE'], (r: PermissionRequestResult) => resolve(r));
    });
    const denied = (res?.authResults ?? []).some(v => v !== 0);
    return !denied;
  }

  build() {
    Column({ space: 12 }) {
      Text('邮件助手')
        .fontSize(20)
        .fontWeight(FontWeight.Bold)
        .margin({ top: 20 });
      Text('请点击输入框后，使用小艺输入法键盘上的麦克风进行语音输入。')
      TextInput({ placeholder: '例如：处理未读邮件', text: this.commandText })
        .onChange((v: string) => this.commandText = v)
        .width('100%')
        .height(56);

      Row({ space: 12 }) {
        Button(this.running ? '处理中…' : '执行', { type: ButtonType.Capsule })
          .onClick(() => this.runOnce())
          .enabled(!this.running)
          .layoutWeight(1);
      }
      .width('100%');

      if (this.resultText) {
        Text(this.resultText)
          .fontSize(14)
          .fontColor('#333333')
          .padding(12)
          .backgroundColor('#F4F6F8')
          .borderRadius(10)
          .width('100%');
      }

      if (this.summaryText) {
        Column({ space: 6 }) {
          Text('摘要')
            .fontSize(14)
            .fontWeight(FontWeight.Medium)
            .fontColor('#333333');
          Text(this.summaryText)
            .fontSize(13)
            .fontColor('#666666')
            .lineHeight(18);
        }
        .padding(12)
        .backgroundColor('#FFFFFF')
        .borderRadius(10)
        .width('100%');
      }

      Text('执行日志')
        .fontSize(16)
        .fontWeight(FontWeight.Medium)
        .margin({ top: 8 });

      List() {
        ForEach(this.logs, (e: AssistantLogEntry) => {
          ListItem() {
            Text(`[${new Date(e.ts).toLocaleTimeString()}] ${e.level.toUpperCase()} ${e.message}`)
              .fontSize(12)
              .fontColor(e.level === 'error' ? '#FF3B30' : (e.level === 'warn' ? '#FF9500' : '#666666'));
          }
        }, (e: AssistantLogEntry) => `${e.ts}-${e.message}`)
      }
      .width('100%')
      .layoutWeight(1);
    }
    .padding(16)
    .width('100%')
    .height('100%');
  }
}

