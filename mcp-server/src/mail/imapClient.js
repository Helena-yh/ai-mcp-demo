import imaps from 'imap-simple';
import { config } from '../config.js';

/**
 * Fetch unread messages (UNSEEN).
 * @returns {Promise<import('../types.js').MailMessage[]>}
 */
export async function fetchUnreadMail() {
  const conn = await connectSimple();
  try {
    await conn.openBox('INBOX');
    const searchCriteria = ['UNSEEN'];
    const fetchOptions = {
      bodies: ['HEADER.FIELDS (FROM TO CC SUBJECT DATE MESSAGE-ID)', 'TEXT'],
      struct: true,
      markSeen: false
    };
    const messages = await conn.search(searchCriteria, fetchOptions);
    const mapped = messages.map(mapSimpleMessage);
    mapped.sort((a, b) => new Date(b.receivedAt) - new Date(a.receivedAt));
    return mapped;
  } finally {
    await conn.end();
  }
}


const connectSimple = async () => {
  if (!config.imap.host || !config.imap.user || !config.imap.password) {
    throw new Error('IMAP config missing');
  }
  const connection = await imaps.connect({
    imap: {
      user: config.imap.user,
      password: config.imap.password,
      host: config.imap.host,
      port: config.imap.port,
      tls: Boolean(config.imap.secure),
      authTimeout: 30000
    }
  });
  return connection;
};

const mapSimpleMessage = (msg) => {
  // IMPORTANT: avoid writing to stdout in MCP stdio mode (stdout is the protocol channel).
  if (process.env.DEBUG_IMAP === 'true') {
    console.error('msg==', JSON.stringify(msg));
  }
  const header = msg.parts.find((p) => p.which.startsWith('HEADER'))?.body || {};
  const bodyPart = msg.parts.find((p) => p.which === 'TEXT')?.body || '';
  const attrs = msg.attributes || {};
  const to = normalizeList(header.to);
  const cc = normalizeList(header.cc);
  const receivedAt = attrs.date ? new Date(attrs.date).toISOString() : new Date().toISOString();
  return {
    id: String(attrs.uid || attrs['x-gm-msgid'] || Date.now()),
    subject: first(header.subject),
    from: first(header.from),
    to,
    cc,
    body: typeof bodyPart === 'string' ? bodyPart : bodyPart.toString?.() || '',
    receivedAt,
    messageId: first(header['message-id']) || ''
  };
};

const normalizeList = (value) => {
  if (!value) return [];
  const arr = Array.isArray(value) ? value : [value];
  return arr
    .flatMap((v) => String(v).split(','))
    .map((s) => s.trim())
    .filter(Boolean);
};

const first = (val) => {
  if (!val) return '';
  if (Array.isArray(val)) return val[0] || '';
  return String(val);
};
