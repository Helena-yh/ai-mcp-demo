# MCP Server (Mail + NLP)

Node 18+ Fastify service that fetches mail via IMAP/POP3-style adapter (S0: IMAP) and exposes NLP endpoints for classify/summary/quick reply with pluggable providers (Qianwen). Designed to match the Harmony client contract (`AppConfig.mcpAgent.endpoint`).

## Endpoints
- `GET /healthz`
- `GET /mcp/mail/unread` → `MailMessage[]` with extra fields: `category`, `actions`, `meeting?`, `classifyError?`
- `POST /mcp/nlp/classify` → `ClassificationResult`
- `POST /mcp/nlp/summary` → `SummaryResult`
- `POST /mcp/nlp/reply?stream=true|false` → `QuickReply[]` or SSE chunks when `stream=true` and `ENABLE_STREAM=true`.

Tip: set header `x-model-provider: qianwen|mock` to override provider for NLP endpoints (and `/mcp/mail/unread`).

Error body: `{"code": "MODEL_TIMEOUT|MAIL_TIMEOUT|BAD_REQUEST|AUTH_FAILED|INTERNAL_ERROR", "message": "..."}`.

## Config
Two options (choose one):
- Env vars (or `.env` via `dotenv`)
- Config file `config.local.json`, fields:
  - `port`, `authToken`
  - `modelProvider` (`mock|qianwen`), `qianwenApiKey`
  - `timeoutMs`, `enableStream`
  - `imap.host`, `imap.port`, `imap.secure`, `imap.user`, `imap.password`

## Run
```bash
npm install
npm run dev
# auth currently disabled for local testing
curl http://localhost:3000/healthz
```

## MCP (standard protocol) support

This repo keeps the existing REST API **unchanged**, and additionally provides a **standard MCP stdio server** entrypoint.

- Run MCP server (stdio):

```bash
npm run mcp:stdio
```

- Exposed MCP capabilities:
  - **Resource**: `mail://unread` (unread IMAP INBOX messages)
  - **Tools**:
    - `mail.fetch_unread` (optional `limit`, `newestFirst`)
    - `nlp.classify` (`mail`, optional `provider`)
    - `nlp.summary` (`mail`, optional `provider`)
    - `nlp.reply` (`mail`, optional `provider`)

Note: When using MCP stdio transport, do **not** write logs to stdout (stdout is reserved for the protocol). This repo uses stderr-gated debug logs via env vars like `DEBUG_IMAP=true`.

## Provider notes
- Qianwen: OpenAI-compatible `https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions`
- Mock: keyword-based fallback.

## Mail adapter
IMAP pulls from INBOX (UNSEEN).

## Logging & auth
- Bearer token check (skip when `MCP_AUTH_TOKEN` empty).
- Request/response auditing with reqId and provider hint.
