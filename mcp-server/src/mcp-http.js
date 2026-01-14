import nodemailer from 'nodemailer';
import { config } from './config.js';
import { fetchUnreadMail } from './mail/imapClient.js';
import { buildProvider } from './providers/index.js';

const parseCnDateTimeToMs = (text) => {
  const s = String(text || '').trim();
  if (!s) return 0;

  // Examples:
  // 2026年1月13日（星期二）上午10:30
  // 2026年01月13日 10:30
  // 2026-01-13 10:30
  const m = s.match(
    /(\d{4})\s*(?:年|[-/\.])\s*(\d{1,2})\s*(?:月|[-/\.])\s*(\d{1,2})\s*(?:日)?(?:\s*（[^）]*）|\s*\([^)]*\))?\s*(上午|下午|晚上|中午|凌晨|早上)?\s*(\d{1,2})\s*[:：]\s*(\d{2})/i
  );
  if (!m) return 0;

  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  const ampm = m[4] ? String(m[4]) : '';
  let hour = parseInt(m[5], 10);
  const minute = parseInt(m[6], 10);

  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return 0;
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return 0;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return 0;

  // basic AM/PM handling
  if (ampm.includes('下午') || ampm.includes('晚上')) {
    if (hour < 12) hour += 12;
  } else if (ampm.includes('凌晨')) {
    // keep as-is
  } else if (ampm.includes('中午')) {
    if (hour < 11) hour += 12;
  }

  const d = new Date(year, month - 1, day, hour, minute, 0, 0);
  const ms = d.getTime();
  return Number.isFinite(ms) ? ms : 0;
};

const toMs = (v) => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return 0;
  const t = Date.parse(s);
  if (Number.isFinite(t)) return t;
  // fallback for Chinese datetime formats produced by the model or email body
  return parseCnDateTimeToMs(s);
};

const normalizeMailForHarmony = (mail) => {
  const receivedAtMs = toMs(mail?.receivedAt) || Date.now();
  return { ...mail, receivedAt: receivedAtMs };
};

const normalizeClassificationForHarmony = (raw) => {
  if (!raw || typeof raw !== 'object') return raw;
  const out = { ...raw };
  if (out.meeting && typeof out.meeting === 'object') {
    // IMPORTANT: do NOT preserve invalid string fields like endTime: "".
    // Build a clean meeting object and only attach parsed numeric timestamps.
    const inMeeting = out.meeting;
    const startMs = toMs(inMeeting.startTime);
    const endMs = toMs(inMeeting.endTime);

    /** @type {Record<string, unknown>} */
    const meeting = {};
    if (typeof inMeeting.title === 'string' && inMeeting.title.trim()) meeting.title = inMeeting.title.trim();
    if (typeof inMeeting.location === 'string' && inMeeting.location.trim()) meeting.location = inMeeting.location.trim();
    if (Array.isArray(inMeeting.attendees)) meeting.attendees = inMeeting.attendees;
    if (startMs) meeting.startTime = startMs;
    if (endMs) meeting.endTime = endMs;

    out.meeting = meeting;
  }
  return out;
};

const toToolResult = (data) => ({
  content: [{ type: 'text', text: JSON.stringify(data) }],
  structuredContent: data
});

const toErrorResult = (code, message) => ({
  isError: true,
  content: [{ type: 'text', text: JSON.stringify({ code, message }) }],
  structuredContent: { code, message }
});

const fmt = (ms) => {
  if (!ms) return '';
  const d = new Date(ms);
  const mm = `${d.getMonth() + 1}`.padStart(2, '0');
  const dd = `${d.getDate()}`.padStart(2, '0');
  const hh = `${d.getHours()}`.padStart(2, '0');
  const mi = `${d.getMinutes()}`.padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
};

const buildConflictReply = ({ mail, meeting, conflicts }) => {
  const subject = typeof mail?.subject === 'string' ? mail.subject.trim() : '';
  const title = typeof meeting?.title === 'string' ? meeting.title.trim() : (subject || '会议');
  const startMs = toMs(meeting?.startTime);
  const endMs = toMs(meeting?.endTime) || (startMs ? startMs + 60 * 60 * 1000 : 0);
  const location = typeof meeting?.location === 'string' ? meeting.location.trim() : '';

  const conflictItems = (conflicts || [])
    .map((e) => ({
      title: typeof e?.title === 'string' ? e.title.trim() : '已有日程',
      startTime: toMs(e?.startTime),
      endTime: toMs(e?.endTime)
    }))
    .filter((e) => e.startTime && e.endTime)
    .slice(0, 3);

  const alt1Start = endMs ? endMs + 30 * 60 * 1000 : 0;
  const duration = startMs && endMs ? Math.max(30 * 60 * 1000, endMs - startMs) : 60 * 60 * 1000;
  const alt1End = alt1Start ? alt1Start + duration : 0;
  const alt2Start = startMs ? startMs + 24 * 60 * 60 * 1000 : 0;
  const alt2End = alt2Start ? alt2Start + duration : 0;

  const alternatives = [
    alt1Start ? `${fmt(alt1Start)} - ${fmt(alt1End)}` : '',
    alt2Start ? `${fmt(alt2Start)} - ${fmt(alt2End)}` : ''
  ].filter(Boolean);

  const conflictsText = conflictItems.length
    ? `我在该时段已有安排：${conflictItems.map((c) => `${fmt(c.startTime)}-${fmt(c.endTime)}（${c.title}）`).join('；')}。`
    : '我在该时段已有安排，可能时间冲突。';

  const locationText = location ? `地点：${location}。` : '';
  const meetingTimeText = startMs ? `原会议时间：${fmt(startMs)} - ${fmt(endMs)}。` : '';

  const suggestText = alternatives.length
    ? `是否方便调整为以下时间之一：${alternatives.join('；')}？`
    : '是否方便调整到其他时间？';

  const body = `关于「${title}」：${meetingTimeText}${locationText}${conflictsText}${suggestText}`;
  return { body, alternatives };
};

const parseEmailAddress = (from) => {
  const s = String(from || '').trim();
  const m = s.match(/<([^>]+)>/);
  if (m && m[1]) return m[1].trim();
  // fallback: first token that contains '@'
  const tokens = s.split(/[,\s]+/).filter(Boolean);
  const found = tokens.find((t) => t.includes('@'));
  return found ? found.trim() : s;
};

const smtpTransport = () => {
  if (!config.smtp?.host || !config.smtp?.user || !config.smtp?.password) {
    throw new Error('SMTP config missing');
  }
  return nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: Boolean(config.smtp.secure),
    auth: { user: config.smtp.user, pass: config.smtp.password }
  });
};

export function registerMcpHttpRoutes(fastify) {
  fastify.post('/mcp', async (request) => {
    const body = request.body;
    const jsonrpc = body?.jsonrpc;
    const id = body?.id;
    const method = body?.method;
    const params = body?.params || {};

    if (jsonrpc !== '2.0' || (typeof method !== 'string')) {
      return { jsonrpc: '2.0', id: id ?? null, error: { code: -32600, message: 'Invalid Request' } };
    }

    try {
      // minimal MCP support: tools/list, tools/call, resources/list, resources/read
      if (method === 'tools/list') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: [
              { name: 'mail.fetch_unread', description: 'Fetch unread mail messages from IMAP INBOX (UNSEEN).' },
              { name: 'nlp.classify', description: 'Classify mail into meeting/approval/other.' },
              { name: 'nlp.summary', description: 'Summarize mail into Chinese summary + decision points.' },
              { name: 'nlp.reply', description: 'Generate 3~5 Chinese quick replies for a mail.' },
              { name: 'meeting.conflict_reply', description: 'Generate a conflict/reschedule reply body based on calendar conflicts.' },
              { name: 'mail.send_reply', description: 'Send a reply email to the sender (SMTP).' }
            ]
          }
        };
      }

      if (method === 'resources/list') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            resources: [
              {
                uri: 'mail://unread',
                name: 'Unread Mail (IMAP)',
                description: 'Fetch unread mail messages from IMAP INBOX (UNSEEN).',
                mimeType: 'application/json'
              }
            ]
          }
        };
      }

      if (method === 'resources/read') {
        const uri = params?.uri;
        if (uri !== 'mail://unread') {
          return { jsonrpc: '2.0', id, result: { contents: [] } };
        }
        const mails = await fetchUnreadMail();
        const normalized = mails.map(normalizeMailForHarmony);
        return {
          jsonrpc: '2.0',
          id,
          result: { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(normalized) }] }
        };
      }

      if (method === 'tools/call') {
        const name = params?.name;
        const args = params?.arguments || {};

        if (name === 'mail.fetch_unread') {
          const limit = typeof args.limit === 'number' ? args.limit : undefined;
          const newestFirst = args.newestFirst !== false;
          const mails = await fetchUnreadMail();
          const normalized = mails.map(normalizeMailForHarmony);
          const sorted = [...normalized].sort((a, b) => b.receivedAt - a.receivedAt);
          const list = newestFirst ? sorted : sorted.reverse();
          const out = typeof limit === 'number' ? list.slice(0, limit) : list;
          return { jsonrpc: '2.0', id, result: toToolResult(out) };
        }

        if (name === 'nlp.classify') {
          const providerName = typeof args.provider === 'string' ? args.provider : undefined;
          const p = buildProvider(providerName);
          const res = await p.classify(args.mail);
          return { jsonrpc: '2.0', id, result: toToolResult(normalizeClassificationForHarmony(res)) };
        }

        if (name === 'nlp.summary') {
          const providerName = typeof args.provider === 'string' ? args.provider : undefined;
          const p = buildProvider(providerName);
          const res = await p.summarize(args.mail);
          return { jsonrpc: '2.0', id, result: toToolResult(res) };
        }

        if (name === 'nlp.reply') {
          const providerName = typeof args.provider === 'string' ? args.provider : undefined;
          const p = buildProvider(providerName);
          const res = await p.quickReply(args.mail);
          return { jsonrpc: '2.0', id, result: toToolResult(res) };
        }

        if (name === 'meeting.conflict_reply') {
          const res = buildConflictReply({ mail: args.mail, meeting: args.meeting, conflicts: args.conflicts });
          return { jsonrpc: '2.0', id, result: toToolResult(res) };
        }

        if (name === 'mail.send_reply') {
          const mail = args.mail || {};
          const replyBody = typeof args.body === 'string' ? args.body : '';
          if (!replyBody.trim()) {
            return { jsonrpc: '2.0', id, result: toToolResult({ ok: false, message: 'empty body' }) };
          }
          const to = parseEmailAddress(mail.from);
          const subject = typeof mail.subject === 'string' && mail.subject.trim()
            ? (mail.subject.toLowerCase().startsWith('re:') ? mail.subject : `Re: ${mail.subject}`)
            : 'Re: (no subject)';

          const transport = smtpTransport();
          const from = config.smtp.from || config.smtp.user;
          await transport.sendMail({
            from,
            to,
            subject,
            text: replyBody
          });
          return { jsonrpc: '2.0', id, result: toToolResult({ ok: true }) };
        }

        return { jsonrpc: '2.0', id, result: toErrorResult('UNKNOWN_TOOL', `Unknown tool: ${name}`) };
      }

      return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
    } catch (err) {
      const message = err?.message ? String(err.message) : 'Internal error';
      return { jsonrpc: '2.0', id, result: toErrorResult('INTERNAL_ERROR', message) };
    }
  });
}

