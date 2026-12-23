export type ErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'MODULE_INACTIVE'
  | 'SUBSCRIPTION_INACTIVE'
  | 'TENANT_SUSPENDED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION_FAILED'
  | 'RATE_LIMITED'
  | 'LIMIT_REACHED'
  | 'PLAN_REQUIRED'
  | 'INSUFFICIENT_STOCK'
  | 'CREDIT_LIMIT'
  | 'INVALID_STATE'
  | 'POSSIBLE_DUPLICATE'
  | 'PURCHASE_ORDER_REQUIRED'
  | 'INTERNAL';

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  MODULE_INACTIVE: 403,
  SUBSCRIPTION_INACTIVE: 402,
  TENANT_SUSPENDED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  VALIDATION_FAILED: 422,
  RATE_LIMITED: 429,
  LIMIT_REACHED: 409,
  PLAN_REQUIRED: 403,
  INSUFFICIENT_STOCK: 409,
  CREDIT_LIMIT: 409,
  INVALID_STATE: 409,
  POSSIBLE_DUPLICATE: 409,
  PURCHASE_ORDER_REQUIRED: 409,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.status = STATUS[code];
  }
}

export const notFound = (what = 'Resource') => new AppError('NOT_FOUND', `${what} not found`);
export const forbidden = (message = 'You do not have permission to do this', details?: unknown) =>
  new AppError('FORBIDDEN', message, details);
export const conflict = (message: string, details?: unknown) => new AppError('CONFLICT', message, details);
