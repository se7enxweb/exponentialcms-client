/**
 * The errors of the client. Every error the client throws is an ExponentialError; `instanceof` the subclasses, or
 * the `kind` field, tells them apart without parsing messages.
 */

/** One error of a GraphQL answer, as Exponential sends it (`extensions.code` is a stable contract). */
export interface GraphQLErrorEntry {
  message: string;
  locations?: { line: number; column: number }[];
  path?: (string | number)[];
  extensions?: { code?: string; requestId?: string; [key: string]: unknown };
}

export type ExponentialErrorKind =
  | 'graphql'
  | 'http'
  | 'rate-limited'
  | 'shield-challenge'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'invalid-response';

export class ExponentialError extends Error {
  readonly kind: ExponentialErrorKind;
  /** The HTTP status, when an answer came. */
  readonly status: number | undefined;
  /** The X-Request-Id of the answer: quote it when asking the site's administrators. */
  readonly requestId: string | undefined;

  constructor(kind: ExponentialErrorKind, message: string, options: { status?: number | undefined; requestId?: string | undefined; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ExponentialError';
    this.kind = kind;
    this.status = options.status;
    this.requestId = options.requestId;
  }
}

/** The answer had `errors` (and no usable `data` for the caller): see `errors` and `codes`. */
export class ExponentialGraphQLError extends ExponentialError {
  readonly errors: GraphQLErrorEntry[];
  /** Partial data, when the server answered some fields. */
  readonly data: unknown;

  constructor(errors: GraphQLErrorEntry[], data: unknown, options: { status?: number | undefined; requestId?: string | undefined } = {}) {
    super('graphql', errors.map((e) => e.message).join('; ') || 'GraphQL error', options);
    this.name = 'ExponentialGraphQLError';
    this.errors = errors;
    this.data = data;
  }

  /** The `extensions.code` of each error: FORBIDDEN, NOT_FOUND, BAD_USER_INPUT, RATE_LIMITED, ... */
  get codes(): string[] {
    return this.errors.map((e) => e.extensions?.code ?? 'UNKNOWN');
  }

  hasCode(code: string): boolean {
    return this.codes.includes(code);
  }
}

/** An HTTP status other than 2xx without a GraphQL answer to read. */
export class ExponentialHttpError extends ExponentialError {
  readonly body: string;

  constructor(status: number, body: string, requestId?: string) {
    super('http', `HTTP ${status}`, { status, requestId });
    this.name = 'ExponentialHttpError';
    this.body = body;
  }
}

/** 429: the API's rate limit or the request shield's budget. `retryAfterMs` says when to try again. */
export class ExponentialRateLimitError extends ExponentialError {
  readonly retryAfterMs: number | undefined;

  constructor(retryAfterMs: number | undefined, requestId?: string) {
    super('rate-limited', retryAfterMs === undefined ? 'Rate limited' : `Rate limited; retry after ${Math.ceil(retryAfterMs / 1000)} s`, {
      status: 429,
      requestId,
    });
    this.name = 'ExponentialRateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * The request shield answered with its browser check (header `Request-Shield-Challenge`). A program cannot solve
 * it: exempt the API path from the check (`challenge-exempt`) or send a key, which the shield's rules can trust.
 */
export class ExponentialShieldChallengeError extends ExponentialError {
  constructor(status: number, requestId?: string) {
    super('shield-challenge', 'The request shield asks for a browser check; API clients should use an exempt path or a key', {
      status,
      requestId,
    });
    this.name = 'ExponentialShieldChallengeError';
  }
}

export class ExponentialNetworkError extends ExponentialError {
  constructor(cause: unknown) {
    super('network', `Network error: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'ExponentialNetworkError';
  }
}

export class ExponentialTimeoutError extends ExponentialError {
  constructor(timeoutMs: number) {
    super('timeout', `No answer within ${timeoutMs} ms`);
    this.name = 'ExponentialTimeoutError';
  }
}

export class ExponentialAbortError extends ExponentialError {
  constructor(cause?: unknown) {
    super('aborted', 'The request was aborted', { cause });
    this.name = 'ExponentialAbortError';
  }
}

export class ExponentialInvalidResponseError extends ExponentialError {
  constructor(message: string, status?: number, requestId?: string) {
    super('invalid-response', message, { status, requestId });
    this.name = 'ExponentialInvalidResponseError';
  }
}
