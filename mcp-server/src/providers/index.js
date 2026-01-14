import { config } from '../config.js';
import { QianwenProvider } from './qianwenProvider.js';
import { MockProvider } from './mockProvider.js';

/**
 * @param {string} name
 */
export const buildProvider = (name = config.modelProvider) => {
  const raw = String(name || 'mock');
  const key = raw.toLowerCase();
  // Support:
  // - "qianwen" as provider name
  // - "qwen*" (e.g. qwen3-max-preview) as a model name, still using qianwen provider
  if (key === 'qianwen' || key.startsWith('qwen') || key.includes('qwen')) {
    return new QianwenProvider({
      apiKey: config.qianwenApiKey,
      timeoutMs: config.timeoutMs,
      model: key === 'qianwen' ? undefined : raw
    });
  }
  return new MockProvider();
};
