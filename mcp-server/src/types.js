/**
 * @typedef {Object} MailMessage
 * @property {string} id
 * @property {string} subject
 * @property {string} from
 * @property {string[]} to
 * @property {string[]=} cc
 * @property {string} body
 * @property {string} receivedAt
 * @property {Array<{name: string, size: number, mime?: string, url?: string}>=} attachments
 * @property {string=} messageId
 */

/**
 * @typedef {'meeting' | 'approval' | 'other'} Category
 */

/**
 * @typedef {Object} MeetingInfo
 * @property {string} title
 * @property {string} startTime
 * @property {string=} endTime
 * @property {string=} location
 * @property {string[]=} attendees
 */

/**
 * @typedef {Object} ApprovalInfo
 * @property {string[]} decisionPoints
 */

/**
 * @typedef {Object} ClassificationResult
 * @property {Category} category
 * @property {MeetingInfo=} meeting
 * @property {Action[]} actions
 */

/**
 * @typedef {'reply' | 'mark_read'} ActionType
 */

/**
 * @typedef {Object} Action
 * @property {ActionType} type
 * @property {string} label
 * @property {string=} body
 */

/**
 * @typedef {Object} SummaryResult
 * @property {string} summary
 * @property {string[]} decisionPoints
 */

/**
 * @typedef {Object} QuickReply
 * @property {string} label
 * @property {string} body
 */

/**
 * @typedef {Object} ErrorPayload
 * @property {string} code
 * @property {string} message
 */

/**
 * @typedef {Object} AnalyzedMail
 * @property {MailMessage} mail
 * @property {ClassificationResult=} classify
 * @property {SummaryResult=} summary
 * @property {ErrorPayload=} classifyError
 * @property {ErrorPayload=} summaryError
 */
