import * as reminderAgentManager from '@ohos.reminderAgentManager';
import { Logger } from '../log/Logger';

export interface ReminderRule {
  type: 'time' | 'location' | 'attachment';
  offsetMinutes?: number;
  note?: string;
}

interface ReminderTypeMap {
  CALENDAR: number;
  LOCATION: number;
}

interface CalendarReminderRequest {
  reminderType: number;
  triggerTime: number;
  title: string;
  content: string;
}

interface GeoCoordinate {
  latitude: number;
  longitude: number;
  radius: number;
}

interface LocationReminderRequest {
  reminderType: number;
  notificationId: number;
  coordinate: GeoCoordinate;
  title: string;
  content: string;
}

type ReminderRequest = CalendarReminderRequest | LocationReminderRequest;

interface ReminderAgentApi {
  ReminderType?: ReminderTypeMap;
  publishReminder?: (req: ReminderRequest) => Promise<void>;
}

export class ReminderBridge {
  private log: Logger = new Logger('ReminderBridge');

  async bindReminder(eventId: string, rules: ReminderRule[]): Promise<void> {
    if (!eventId || String(eventId).trim().length === 0) {
      this.log.warn('bindReminder skipped: empty eventId');
      return;
    }
    const reminderAgent: ReminderAgentApi = reminderAgentManager as ReminderAgentApi;
    if (!reminderAgent?.publishReminder || !reminderAgent?.ReminderType) {
      this.log.warn('reminderAgentManager unavailable');
      return;
    }

    for (const rule of rules) {
      try {
        if (rule.type === 'time') {
          const triggerTime = Date.now() + (rule.offsetMinutes ?? 10) * 60 * 1000;
          const req: CalendarReminderRequest = {
            reminderType: reminderAgent.ReminderType.CALENDAR,
            triggerTime,
            title: rule.note ?? '日程提醒',
            content: `事件 ${eventId}`
          };
          await reminderAgent.publishReminder(req);
          continue;
        }

        if (rule.type === 'location') {
          const req: LocationReminderRequest = {
            reminderType: reminderAgent.ReminderType.LOCATION,
            notificationId: Date.now(),
            coordinate: { latitude: 0, longitude: 0, radius: 200 },
            title: rule.note ?? '到达后提醒',
            content: `事件 ${eventId}`
          };
          await reminderAgent.publishReminder(req);
          continue;
        }

        if (rule.type === 'attachment') {
          this.log.info('attachment rule skipped', JSON.stringify({ eventId, note: rule.note ?? '' }));
        }
      } catch (err) {
        this.log.error('bindReminder failed', JSON.stringify({ rule, err }));
      }
    }
  }
}

