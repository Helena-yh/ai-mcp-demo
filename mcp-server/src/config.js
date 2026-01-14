import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const loadLocalConfig = () => {
  try {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    const root = path.resolve(__dirname, '..');
    const localPath = path.join(root, 'config.local.json');
    if (fs.existsSync(localPath)) {
      const raw = fs.readFileSync(localPath, 'utf8');
      return JSON.parse(raw);
    }
  } catch (err) {
    console.warn('Failed to load config.local.json, falling back to env only', err);
  }
  return {};
};

const local = loadLocalConfig();
// IMPORTANT: avoid writing to stdout in MCP stdio mode (stdout is the protocol channel).
if (process.env.DEBUG_CONFIG === 'true') {
  console.error('local====', local);
}
const numberOr = (val, fallback) => {
  const num = parseInt(val, 10);
  return Number.isFinite(num) ? num : fallback;
};
const boolOr = (val, fallback) => {
  if (val === undefined || val === null) return fallback;
  if (typeof val === 'boolean') return val;
  return String(val).toLowerCase() === 'true';
};

export const config = {
  port: numberOr(local.port, 3000),
  authToken: local.authToken,
  modelProvider: local.modelProvider,
  qianwenApiKey: local.qianwenApiKey,
  enableStream: boolOr(local.enableStream, false),
  timeoutMs: numberOr(local.timeoutMs, 30000),
  imap: {
    host: local.imap?.host,
    port: numberOr(local.imap?.port, 993),
    secure: boolOr(local.imap?.secure, true),
    user: local.imap?.user,
    password: local.imap?.password
  },
  smtp: {
    host: local.smtp?.host,
    port: numberOr(local.smtp?.port, 465),
    secure: boolOr(local.smtp?.secure, true),
    user: local.smtp?.user,
    password: local.smtp?.password,
    from: local.smtp?.from
  }
};
