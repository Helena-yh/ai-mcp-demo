import Fastify from 'fastify';
import cors from '@fastify/cors';
import accepts from '@fastify/accepts';
import { nanoid } from 'nanoid';
import os from 'os';
import { config } from './config.js';
import authPlugin from './plugins/auth.js';
import { registerMcpHttpRoutes } from './mcp-http.js';

const fastify = Fastify({
  logger: {
    level: process.env.LOG_LEVEL || 'info',
    transport: process.env.NODE_ENV === 'development' ? { target: 'pino-pretty' } : undefined
  },
  requestIdLogLabel: 'reqId',
  genReqId: () => nanoid(8)
});

await fastify.register(cors, { origin: true });
await fastify.register(accepts);
await fastify.register(authPlugin);
fastify.get('/healthz', async () => ({ status: 'ok' }));
registerMcpHttpRoutes(fastify);

fastify.addHook('onResponse', async (request, reply) => {
  request.log.info({
    status: reply.statusCode,
    method: request.method,
    url: request.url,
    provider: request.headers['x-model-provider'] || config.modelProvider,
    durationMs: reply.getResponseTime()
  }, 'audit');
});

const start = async () => {
  try {
    const host = '0.0.0.0';
    const port = config.port;
    await fastify.listen({ host, port });

    const urls = getLanUrls(port);
    fastify.log.info({ host, port }, 'MCP HTTP server started');
    fastify.log.info(`Health: ${urls.map((u) => `${u}/healthz`).join(' | ')}`);
    fastify.log.info(`MCP: ${urls.map((u) => `${u}/mcp`).join(' | ')}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

start();

function getLanUrls(port) {
  /** @type {string[]} */
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    const list = ifs[name] || [];
    for (const it of list) {
      if (!it || it.family !== 'IPv4' || it.internal) continue;
      out.push(`http://${it.address}:${port}`);
    }
  }
  if (out.length === 0) {
    out.push(`http://127.0.0.1:${port}`);
  }
  return Array.from(new Set(out));
}
