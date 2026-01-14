export type MailCategory = 'meeting' | 'approval' | 'other';

export interface MailMessage {
  id: string;
  subject: string;
  from: string;
  to: string[];
  cc?: string[];
  body: string;
  receivedAt: number;
  attachments?: string[];
}

export interface MeetingInfo {
  title: string;
  startTime: number;
  endTime?: number;
  location?: string;
  attendees?: string[];
}

export interface ApprovalInfo {
  decisionPoints: string[];
}

export interface ClassificationResult {
  category: MailCategory;
  meeting?: MeetingInfo;
  approval?: ApprovalInfo;
  summary?: string;
}

