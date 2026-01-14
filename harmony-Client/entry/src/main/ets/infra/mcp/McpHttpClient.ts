import http from '@ohos.net.http';
import { AppConfig } from '../../config/AppConfig';
import { Logger } from '../log/Logger';

interface JsonRpcErrorObject {
  code: number;
  message: string;
}

interface JsonRpcRequest {
  jsonrpc: string;
  id: string;
  method: string;
  params?: object;
}

interface JsonRpcResponse {
  jsonrpc: string;
  id: string;
  result?: object;
  error?: JsonRpcErrorObject;
}

interface McpTextContent {
  type: string;
  text: string;
}

interface McpToolResult {
  content?: McpTextContent[];
  structuredContent?: object;
  isError?: boolean;
}

interface ToolsCallParams {
  name: string;
  arguments: object;
}

interface ToolsCallResultEnvelope {
  // MCP tool call returns a ToolResult-like object
  content?: McpTextContent[];
  structuredContent?: object;
  isError?: boolean;
}

export class McpHttpClient {
  private endpoint: string;
  private log: Logger = new Logger('McpHttpClient');

  constructor(endpoint?: string) {
    this.endpoint = endpoint ?? AppConfig.mcpAgent.endpoint;
  }

  async callTool<T>(name: string, args: object): Promise<T> {
    const params: ToolsCallParams = { name, arguments: args };
    const result = await this.requestOrThrow('tools/call', params);
    const toolRes = result as ToolsCallResultEnvelope;
    if (toolRes.isError) {
      const msg = this.pickText(toolRes) || 'tool error';
      throw new Error(msg);
    }
    // Prefer structuredContent, fallback to JSON text
    if (toolRes.structuredContent) {
      return toolRes.structuredContent as T;
    }
    const text = this.pickText(toolRes);
    if (text) {
      return JSON.parse(text) as T;
    }
    throw new Error('empty tool result');
  }

  private pickText(toolRes: McpToolResult): string {
    const c = toolRes.content;
    if (!c || c.length === 0) return '';
    const first = c[0];
    return first?.text ? String(first.text) : '';
  }

  private async requestOrThrow(method: string, params?: object): Promise<object> {
    const client = http.createHttp();
    const id = this.newId();
    const req: JsonRpcRequest = {
      jsonrpc: '2.0',
      id,
      method,
      ...(params ? { params } : {})
    };
    const url = `${this.endpoint}/mcp`;
    try {
      const resp = await client.request(url, {
        method: http.RequestMethod.POST,
        header: { 'Content-Type': 'application/json' },
        extraData: JSON.stringify(req)
      });
      if (resp.responseCode < 200 || resp.responseCode >= 300) {
        const raw = String(resp.result ?? '');
        const snippet = raw.length > 200 ? `${raw.slice(0, 200)}...` : raw;
        this.log.error('mcp http non-2xx', JSON.stringify({ url, code: resp.responseCode, body: snippet }));
        throw new Error(`mcp http non-2xx:${resp.responseCode} url=${url}`);
      }
      const parsed = JSON.parse(String(resp.result)) as JsonRpcResponse;
      if (parsed.error) {
        this.log.error('mcp jsonrpc error', JSON.stringify({ url, code: parsed.error.code, message: parsed.error.message }));
        throw new Error(`mcp jsonrpc error:${parsed.error.code}:${parsed.error.message}`);
      }
      if (!parsed.result) {
        this.log.error('mcp empty result', JSON.stringify({ url }));
        throw new Error('mcp empty result');
      }
      return parsed.result;
    } catch (err) {
      const msg = err?.message ? String(err.message) : String(err);
      this.log.error('mcp request exception', JSON.stringify({ url, err: msg }));
      throw err as Error;
    } finally {
      client.destroy();
    }
  }

  private newId(): string {
    return `mcp_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  }
}

