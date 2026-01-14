import { NlpProvider } from './baseProvider.js';

const classifySystemPrompt = `你是邮件助手。你需要对邮件进行分类，并根据分类生成“快捷操作”。

分类规则：
- meeting：会议/邀请/日程（包含会议邀请、日历邀请、参会确认等）
- approval：审批/签署/同意/确认（需要给出同意或驳回）
- other：其它类型

输出要求（严格遵守）：
- 只输出 JSON，不要解释、不要 Markdown、不要代码块。
- 必须输出以下 JSON Schema：
{
  "category": "meeting|approval|other",
  "meeting": {
    "title": "string?",
    "startTime": "string?",
    "endTime": "string?",
    "location": "string?"
  },
  "actions": [
    {"type": "reply|mark_read", "label": "string", "body": "string?"}
  ]
}

actions 规则（非常重要）：
- 如果 category=meeting：actions 必须且只能有 2 个，label 必须分别为 "确认参加" 与 "无法出席"，type 都是 "reply"，body 为对应的中文简短回复。
- 如果 category=approval：actions 必须且只能有 2 个，label 必须分别为 "同意" 与 "驳回"，type 都是 "reply"，body 为对应的中文简短回复。
- 如果 category=other：actions 必须且只能有 1 个，type="mark_read"，label="标记已读"。

meeting 规则（仅当 category=meeting 时）：
- 必须尽可能从邮件中提取会议开始时间 startTime（ISO 字符串优先；无法确定可为空）。
- 尽可能提取会议地点 location（例如会议室/腾讯会议/Zoom/Teams 链接；无法确定可为空）。
- title 可用主题，endTime 可选。
如果不是 meeting，meeting 返回空对象 {} 或者省略字段（推荐 {}）。
`;

const summarySystemPrompt = `请为邮件生成简洁中文摘要（<=200字）和决策要点（3~5条）。
输出 JSON：
{"summary": "...", "decisionPoints": ["..."]}`;

const replySystemPrompt = `根据邮件内容生成 3~5 条中文快捷回复，避免 Markdown。
输出 JSON 数组： [{"label": "string", "body": "string"}]
只输出 JSON，不要解释。`;

export class OpenAiLikeProvider extends NlpProvider {
  /**
   * @param {object} options
   * @param {string} options.apiKey
   * @param {string} options.baseURL
   * @param {string} [options.model]
   * @param {number} [options.timeoutMs]
   */
  constructor(options) {
    super(options);
    this.apiKey = options.apiKey;
    this.baseURL = options.baseURL;
    this.model = options.model || 'default';
    this.timeoutMs = options.timeoutMs || 30000;
  }

  /** @param {import('../types.js').MailMessage} mail */
  async classify(mail) {
    const content = serializeMail(mail);
    const json = await this.chatCompletion({
      system: classifySystemPrompt,
      user: content,
      stream: false
    });
    return parseJson(json);
  }

  /** @param {import('../types.js').MailMessage} mail */
  async summarize(mail) {
    const content = serializeMail(mail);
    const json = await this.chatCompletion({
      system: summarySystemPrompt,
      user: content,
      stream: false
    });
    return parseJson(json);
  }

  /** @param {import('../types.js').MailMessage} mail */
  async quickReply(mail) {
    const content = serializeMail(mail);
    const json = await this.chatCompletion({
      system: replySystemPrompt,
      user: content,
      stream: false
    });
    return parseJson(json);
  }

  /**
   * @param {{system: string, user: string, stream?: boolean}} params
   * @returns {Promise<string>}
   */
  async chatCompletion(params) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const resp = await fetch(`${this.baseURL}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {})
      },
      body: JSON.stringify({
        model: this.model,
        stream: Boolean(params.stream),
        messages: [
          { role: 'system', content: params.system },
          { role: 'user', content: params.user }
        ]
      })
    }).finally(() => clearTimeout(timer));

    if (!resp.ok) {
      const text = await resp.text();
      throw new Error(`Model request failed: ${resp.status} ${text}`);
    }

    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new Error('Empty model response');
    return content;
  }
}

// DashScope compatible-mode may reject overly long message content.
// Error seen: "Range of input length should be [1, 258048]".
// We keep a safe margin and truncate by UTF-8 bytes.
const MAX_USER_CONTENT_BYTES = 240_000;

const serializeMail = (mail) => {
  const content = [
    `Subject: ${mail.subject || ''}`,
    `From: ${mail.from || ''}`,
    `To: ${(mail.to || []).join(', ')}`,
    mail.cc?.length ? `Cc: ${mail.cc.join(', ')}` : '',
    `ReceivedAt: ${mail.receivedAt || ''}`,
    'Body:',
    mail.body || ''
  ]
    .filter(Boolean)
    .join('\n');

  const trimmed = content.trim();
  const safe = trimmed ? trimmed : 'No mail content.';
  return truncateUtf8(safe, MAX_USER_CONTENT_BYTES);
};

const truncateUtf8 = (text, maxBytes) => {
  const str = String(text || '');
  if (Buffer.byteLength(str, 'utf8') <= maxBytes) return str;

  // binary search the longest prefix whose utf8 byte length <= maxBytes
  let lo = 0;
  let hi = str.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const slice = str.slice(0, mid);
    if (Buffer.byteLength(slice, 'utf8') <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  return str.slice(0, lo);
};

const parseJson = (text) => {
  const trimmed = String(text || '').trim();
  // handle fenced code blocks: ```json ... ```
  const unfenced = trimmed
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  const startObj = unfenced.indexOf('{');
  const startArr = unfenced.indexOf('[');
  const start =
    startObj === -1 ? startArr : startArr === -1 ? startObj : Math.min(startObj, startArr);
  const slice = start >= 0 ? unfenced.slice(start) : unfenced;
  return JSON.parse(slice);
};
