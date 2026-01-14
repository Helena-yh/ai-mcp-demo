import * as z from 'zod/v4';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import pTimeout from 'p-timeout';

import { config } from './config.js';
import { fetchUnreadMail } from './mail/imapClient.js';
import { buildProvider } from './providers/index.js';

const mailSchema = z
  .object({
    id: z.string().optional(),
    subject: z.string().default(''),
    from: z.string().default(''),
    to: z.array(z.string()).default([]),
    cc: z.array(z.string()).optional(),
    body: z.string().default(''),
    receivedAt: z.string().default(''),
    messageId: z.string().optional()
  })
  .passthrough();

const withTimeout = (promise, options = {}) =>
  pTimeout(promise, {
    milliseconds: config.timeoutMs,
    message: options.message || 'Timeout'
  });

const toToolResult = (data) => ({
  content: [{ type: 'text', text: JSON.stringify(data) }],
  structuredContent: data
});

const toErrorResult = (err) => {
  const rawMessage = err?.message ? String(err.message) : '';
  const message = rawMessage || 'Internal error';

  let code = 'INTERNAL_ERROR';
  if (err?.name === 'TimeoutError') {
    code = rawMessage.includes('MAIL_TIMEOUT') ? 'MAIL_TIMEOUT' : 'MODEL_TIMEOUT';
  } else if (err?.code) {
    code = String(err.code);
  }
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ code, message }) }],
    structuredContent: { code, message }
  };
};

async function main() {
  const mcpServer = new McpServer({
    name: 'mail-nlp-mcp-server',
    version: '0.1.0'
  });

  const registerToolSafe = (name, meta, handler) =>
    mcpServer.registerTool(name, meta, async (input) => {
      try {
        return await handler(input);
      } catch (err) {
        console.error(`[tool error] ${name}`, err);
        return toErrorResult(err);
      }
    });

  // Resources
  mcpServer.registerResource(
    'mail-unread',
    'mail://unread',
    {
      title: 'Unread Mail (IMAP)',
      description: 'Fetch unread mail messages from IMAP INBOX (UNSEEN).',
      mimeType: 'application/json'
    },
    async (uri) => {
      const mails = await withTimeout(fetchUnreadMail(), { message: 'MAIL_TIMEOUT' });
      return { contents: [{ uri: uri.href, text: JSON.stringify(mails) }] };
    }
  );

  // Tools
  registerToolSafe(
    'mail.fetch_unread',
    {
      title: 'Fetch unread mail',
      description: 'Fetch unread mail messages from IMAP INBOX (UNSEEN).',
      inputSchema: {
        limit: z.number().int().positive().max(200).optional(),
        newestFirst: z.boolean().optional()
      }
    },
    async ({ limit, newestFirst }) => {
      const mails = await withTimeout(fetchUnreadMail(), { message: 'MAIL_TIMEOUT' });
      const sorted = [...mails].sort((a, b) => new Date(b.receivedAt) - new Date(a.receivedAt));
      const list = newestFirst === false ? sorted.reverse() : sorted;
      const out = typeof limit === 'number' ? list.slice(0, limit) : list;
      return toToolResult(out);
    }
  );

  registerToolSafe(
    'nlp.classify',
    {
      title: 'Classify mail',
      description: 'Classify a mail message into meeting/approval/other and return suggested actions.',
      inputSchema: {
        mail: mailSchema,
        provider: z.string().optional()
      }
    },
    async ({ mail, provider }) => {
      const p = buildProvider(provider);
      const res = await withTimeout(p.classify(mail), { message: 'MODEL_TIMEOUT' });
      return toToolResult(res);
    }
  );

  registerToolSafe(
    'nlp.summary',
    {
      title: 'Summarize mail',
      description: 'Generate a concise Chinese summary and decision points for a mail message.',
      inputSchema: {
        mail: mailSchema,
        provider: z.string().optional()
      }
    },
    async ({ mail, provider }) => {
      const p = buildProvider(provider);
      const res = await withTimeout(p.summarize(mail), { message: 'MODEL_TIMEOUT' });
      return toToolResult(res);
    }
  );

  registerToolSafe(
    'nlp.reply',
    {
      title: 'Quick replies for mail',
      description: 'Generate 3~5 Chinese quick replies for a mail message.',
      inputSchema: {
        mail: mailSchema,
        provider: z.string().optional()
      }
    },
    async ({ mail, provider }) => {
      const p = buildProvider(provider);
      const res = await withTimeout(p.quickReply(mail), { message: 'MODEL_TIMEOUT' });
      return toToolResult(res);
    }
  );

  // Safety: do not write to stdout in stdio transport (stdout is the protocol channel).
  // Use stderr for any logs.
  process.on('unhandledRejection', (reason) => {
    console.error('unhandledRejection', reason);
  });
  process.on('uncaughtException', (error) => {
    console.error('uncaughtException', error);
  });

  const transport = new StdioServerTransport();
  await mcpServer.connect(transport);
  console.error('MCP stdio server running');
}

main().catch((error) => {
  console.error('MCP server failed to start:', error);
  process.exit(1);
});

