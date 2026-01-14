import { hilog } from '@kit.PerformanceAnalysisKit';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogFields {
  message: string;
  data?: string;
}

// 统一日志封装：使用 hilog，避免业务代码散落 console.*
export class Logger {
  private domain: number;
  private tag: string;

  constructor(tag: string, domain: number = 0x0000) {
    this.tag = tag;
    this.domain = domain;
  }

  debug(message: string, data?: string): void {
    this.write('debug', { message, data });
  }

  info(message: string, data?: string): void {
    this.write('info', { message, data });
  }

  warn(message: string, data?: string): void {
    this.write('warn', { message, data });
  }

  error(message: string, data?: string): void {
    this.write('error', { message, data });
  }

  private write(level: LogLevel, fields: LogFields): void {
    const suffix = fields.data ? ` %{public}s` : '';
    const fmt = `%{public}s${suffix}`;
    const args = fields.data ? [fields.message, fields.data] : [fields.message];

    if (level === 'error') {
      hilog.error(this.domain, this.tag, fmt, ...args);
      return;
    }
    if (level === 'warn') {
      hilog.warn(this.domain, this.tag, fmt, ...args);
      return;
    }
    hilog.info(this.domain, this.tag, fmt, ...args);
  }
}

