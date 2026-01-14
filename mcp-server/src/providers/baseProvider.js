/**
 * @typedef {import('../types.js').MailMessage} MailMessage
 */

export class NlpProvider {
  /**
   * @param {object} options
   */
  constructor(options = {}) {
    this.options = options;
  }

  /** @param {MailMessage} _mail */
  async classify(_mail) {
    throw new Error('Not implemented');
  }

  /** @param {MailMessage} _mail */
  async summarize(_mail) {
    throw new Error('Not implemented');
  }

  /** @param {MailMessage} _mail */
  async quickReply(_mail) {
    throw new Error('Not implemented');
  }
}
