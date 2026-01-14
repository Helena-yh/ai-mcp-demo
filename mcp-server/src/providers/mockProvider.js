import { NlpProvider } from './baseProvider.js';

const containsAny = (text, keywords) =>
  keywords.some((kw) => text.toLowerCase().includes(kw.toLowerCase()));

export class MockProvider extends NlpProvider {
  /** @param {import('../types.js').MailMessage} mail */
  async classify(mail) {
    const body = `${mail.subject || ''}\n${mail.body || ''}`.toLowerCase();
    const isMeeting = containsAny(body, ['meeting', 'conference', 'calendar', 'schedule']);
    const isApproval = containsAny(body, ['approve', 'sign', 'review', 'consent']);

    if (isMeeting) {
      return {
        category: 'meeting',
        meeting: {
          title: mail.subject || '会议邀请',
          startTime: mail.receivedAt,
          location: 'TBD'
        },
        actions: [
          { type: 'reply', label: '确认参加', body: '我确认参加，谢谢邀请。' },
          { type: 'reply', label: '无法出席', body: '抱歉我无法出席，本次时间不便。' }
        ]
      };
    }

    if (isApproval) {
      return {
        category: 'approval',
        actions: [
          { type: 'reply', label: '同意', body: '我已确认，同意按此执行。' },
          { type: 'reply', label: '驳回', body: '我已查看，暂不同意，原因如下：' }
        ]
      };
    }

    return { category: 'other', actions: [{ type: 'mark_read', label: '标记已读' }] };
  }

  /** @param {import('../types.js').MailMessage} mail */
  async summarize(mail) {
    const decisionPoints = extractDecisionPoints(mail.body);
    return {
      summary: truncate(mail.body, 200),
      decisionPoints
    };
  }

  /** @param {import('../types.js').MailMessage} mail */
  async quickReply(mail) {
    const summary = truncate(mail.body, 160);
    return [
      { label: '收到', body: `已收到邮件，感谢告知。摘要：${summary}` },
      { label: '确认', body: `已阅，将按要求处理。摘要：${summary}` },
      { label: '询问细节', body: '能否补充更多背景或时间节点？' }
    ];
  }
}

const extractDecisionPoints = (body) => {
  if (!body) return [];
  const bullets = body
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 6)
    .slice(0, 5);
  return bullets;
};

const truncate = (text, len) => {
  if (!text) return '';
  return text.length > len ? `${text.slice(0, len)}...` : text;
};
