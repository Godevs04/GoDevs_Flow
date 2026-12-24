/** Words and limits of customer support, the same for the API, the website and the phone. */
export const SUPPORT_CATEGORIES = {
  problem: 'Something is not working',
  how_to: 'How do I do something',
  billing: 'Plan, bills and payment',
  account: 'Sign-in and users',
  data: 'My data: import, export, corrections',
  idea: 'A suggestion',
  other: 'Something else',
} as const;
export type SupportCategory = keyof typeof SUPPORT_CATEGORIES;

export const SUPPORT_PRIORITIES = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' } as const;
export type SupportPriority = keyof typeof SUPPORT_PRIORITIES;

export const SUPPORT_STATUSES = {
  open: 'New', waiting_support: 'Waiting for support', waiting_customer: 'Waiting for customer', resolved: 'Resolved', closed: 'Closed',
} as const;
export type SupportStatus = keyof typeof SUPPORT_STATUSES;

export type SupportChannelId = 'email' | 'ticket' | 'chat' | 'phone';

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

export const SUPPORT_LIMITS = {
  subject: 150, message: 4000, topic: 300,
  messagesPerConversation: 300, unfinishedPerPerson: 20, callsPerBusiness: 3,
  filesPerMessage: 5, fileBytes: 5 * 1024 * 1024, fileBytesPerBusiness: 200 * 1024 * 1024,
  /** After this many days a resolved conversation no longer opens again by writing in it. */
  reopenDays: 14,
} as const;

export const SUPPORT_FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
