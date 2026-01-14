import { OpenAiLikeProvider } from './openaiLikeProvider.js';

export class QianwenProvider extends OpenAiLikeProvider {
  constructor(options) {
    super({
      ...options,
      baseURL: options.baseURL || 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      model: options.model || 'qwen3-max'
    });
  }
}
