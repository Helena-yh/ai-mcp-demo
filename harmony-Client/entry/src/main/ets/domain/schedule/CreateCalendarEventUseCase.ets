import { MeetingInfo } from '../mail/MailTypes';
import { CalendarBridge } from '../../infra/calendar/CalendarBridge';
import { ReminderBridge, ReminderRule } from '../../infra/reminder/ReminderBridge';

export interface CalendarCreateRequest {
  meeting: MeetingInfo;
  reminderRules: ReminderRule[];
  uiContext: object;
}

// 根据会议邮件信息创建系统日历并配置提醒
export class CreateCalendarEventUseCase {
  private calendar: CalendarBridge;
  private reminder: ReminderBridge;

  constructor(calendar: CalendarBridge, reminder: ReminderBridge) {
    this.calendar = calendar;
    this.reminder = reminder;
  }

  async execute(request: CalendarCreateRequest): Promise<void> {
    const eventId = await this.calendar.createEvent(request.meeting, request.uiContext);
    await this.reminder.bindReminder(eventId, request.reminderRules);
  }
}
