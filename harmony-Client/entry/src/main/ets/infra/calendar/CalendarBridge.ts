import { MeetingInfo } from '../../domain/mail/MailTypes';
import { Logger } from '../log/Logger';

export interface CalendarEvent {
  id?: string;
  title: string;
  startTime: number;
  endTime: number;
  location?: string;
}

// 避免因 SDK 类型声明缺失导致的 “cannot find module”
// 在 HarmonyOS 运行时可通过 requireNapi 拿到系统能力模块。
declare function requireNapi(moduleName: string): unknown;
const calendarApi = requireNapi('calendarManager') as Record<string, unknown>;

/**
 * 系统日历桥接：只保留官方推荐路径（参考 MultiSchedule）
 * - calendarManager.getCalendarManager(UIAbilityContext)
 * - manager.getCalendar()
 * - calendar.addEvent(event, cb)
 */
export class CalendarBridge {
  private log: Logger = new Logger('CalendarBridge');
  private static readonly NATIVE_CALL_TIMEOUT_MS: number = 8000;

  async createEvent(meeting: MeetingInfo, uiContext: object): Promise<string> {
    const startTime = this.normalizeToMs(meeting.startTime);
    if (startTime <= 0) throw new Error('invalid meeting.startTime');
    const endTime = this.normalizeToMs(meeting.endTime) || (startTime + 60 * 60 * 1000);

    // 最简实现（不做 promise/callback 兼容探测）：
    // getCalendarManager(uiContext) -> manager.getCalendar(cb) -> calendar.addEvent(event, cb)
    const getManager = (calendarApi as { getCalendarManager?: (ctx: object) => unknown }).getCalendarManager;
    if (!getManager) throw new Error('calendarManager.getCalendarManager unavailable');
    const manager = getManager(uiContext) as { getCalendar?: (cb: (err: object | undefined, calendar: unknown) => void) => void };
    if (typeof manager.getCalendar !== 'function') throw new Error('CalendarManager.getCalendar unavailable');

    const event: Record<string, unknown> = {
      type: (calendarApi as { EventType?: { NORMAL?: number } }).EventType?.NORMAL,
      title: String(meeting.title || ''),
      startTime,
      endTime
    };
    if (meeting.location) event['location'] = String(meeting.location);

    // 这里保留一个极小的二选一：有的设备是 callback 形态，有的是 Promise 形态
    const calendar = await this.withTimeout(
      (manager.getCalendar!.length >= 1)
        ? new Promise<unknown>((resolve, reject) => {
          this.log.info('createEvent: getCalendar(cb) call', '');
          manager.getCalendar!((err: object | undefined, cal: unknown) => {
            this.log.info('createEvent: getCalendar(cb) returned', JSON.stringify({ hasErr: Boolean(err), hasCalendar: Boolean(cal) }));
            if (err) return reject(new Error(JSON.stringify(err)));
            resolve(cal);
          });
        })
        : Promise.resolve((manager.getCalendar as unknown as () => unknown)()),
      CalendarBridge.NATIVE_CALL_TIMEOUT_MS,
      'getCalendar timeout: 请确认 uiContext 为 UIAbilityContext（建议用 getUIContext().getHostContext()）且设备日历可用'
    );

    const cal = calendar as { addEvent?: (e: Record<string, unknown>, cb: (err2: object | undefined, id: number) => void) => void };
    if (typeof cal.addEvent !== 'function') throw new Error('Calendar.addEvent unavailable');

    const eventId = await this.withTimeout(
      new Promise<string>((resolve, reject) => {
        this.log.info('createEvent: addEvent(cb) call', '');
        cal.addEvent!(event, (err2: object | undefined, id: number) => {
          this.log.info('createEvent: addEvent(cb) returned', JSON.stringify({ hasErr: Boolean(err2), id }));
          if (err2) return reject(new Error(JSON.stringify(err2)));
          resolve(String(id));
        });
      }),
      CalendarBridge.NATIVE_CALL_TIMEOUT_MS,
      'addEvent timeout: addEvent 回调未触发（请确认已授予 WRITE_CALENDAR 且设备日历服务正常）'
    );

    this.log.info('createEvent ok', JSON.stringify({ eventId }));
    return eventId;
  }

  private async withTimeout<T>(p: Promise<T>, timeoutMs: number, label: string): Promise<T> {
    return await new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(label)), timeoutMs);
      p.then((v: T) => {
        clearTimeout(t);
        resolve(v);
      }).catch((e: unknown) => {
        clearTimeout(t);
        reject(e as Error);
      });
    });
  }

  private normalizeToMs(val: unknown): number {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
    if (typeof val === 'string') {
      const t = Date.parse(val);
      if (Number.isFinite(t) && t > 0) return t;
      const n = parseInt(val, 10);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return 0;
  }
}

