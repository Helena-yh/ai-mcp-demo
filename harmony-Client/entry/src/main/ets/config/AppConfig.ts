// 统一的应用配置与敏感参数占位符。
// 请在真实接入前，替换为可用的服务端地址、账号、Token 等信息。
export interface MailConfig {
  imapHost: string;
  imapPort: number;
  username: string;
  password: string;
}

export interface McpAgentConfig {
  endpoint: string;
}

export interface AppConfigSchema {
  mail: MailConfig;
  mcpAgent: McpAgentConfig;
}

export const AppConfig: AppConfigSchema = {
  mail: {
    imapHost: 'imap.qq.com',
    imapPort: 993,
    username: 'REPLACE_ME',
    password: 'REPLACE_ME'
  },
  mcpAgent: {
    endpoint: 'http://10.2.3.33:3000'
  }
};

