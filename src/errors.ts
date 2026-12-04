/**
 * The errors of the client. Every error the client throws is an ExponentialError; `instanceof` the subclasses, or
 * the `kind` field, tells them apart without parsing messages.
 */

/**
 * One error of a GraphQL answer, as Exponential sends it. `extensions.code` is a stable contract (`FORBIDDEN`,
 * `NOT_FOUND`, `BAD_USER_INPUT`, `RATE_LIMITED` ...); `message` is translated and may change.
 *
 * @example
 * ```ts
 * import { ExponentialGraphQLError, type GraphQLErrorEntry } from '@exponentialcms/client';
 *
 * try {
 *   await client.request('{ node(id: 1, urlAlias: "x") { name } }');
 * } catch (error) {
 *   if (error instanceof ExponentialGraphQLError) {
 *     const first: GraphQLErrorEntry | undefined = error.errors[0];
 *     console.log(first?.extensions?.code, first?.path, first?.message);
 *   }
 * }
 * ```
 */
export interface GraphQLErrorEntry {
  message: string;
  locations?: { line: number; column: number }[];
  path?: (string | number)[];
  extensions?: { code?: string; requestId?: string; [key: string]: unknown };
}

/**
 * The kind of an {@link ExponentialError}: a `switch` over it covers every failure without importing every class.
 *
 * @example
 * ```ts
 * import type { ExponentialError, ExponentialErrorKind } from '@exponentialcms/client';
 *
 * function retryable(kind: ExponentialErrorKind): boolean {
 *   return kind === 'network' || kind === 'timeout' || kind === 'rate-limited';
 * }
 * function explain(error: ExponentialError): string {
 *   return retryable(error.kind) ? 'try again later' : error.message;
 * }
 * ```
 */
export type ExponentialErrorKind =
  | 'graphql'
  | 'http'
  | 'rate-limited'
  | 'shield-challenge'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'invalid-response';

/**
 * The base class of every error the client throws. `kind` tells the cases apart; `status` is the HTTP status
 * when an answer came; `requestId` is the server's `X-Request-Id`, to quote when asking the site's administrators.
 *
 * @example
 * ```ts
 * import { ExponentialError } from '@exponentialcms/client';
 *
 * try {
 *   await client.request('{ siteaccess { name } }');
 * } catch (error) {
 *   if (error instanceof ExponentialError) {
 *     console.error(`${error.kind} (HTTP ${error.status ?? '-'}, request ${error.requestId ?? '-'}): ${error.message}`);
 *   } else {
 *     throw error;
 *   }
 * }
 * ```
 */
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

/**
 * The answer had `errors`: see `errors` and `codes`, and `data` for what the server could answer. Thrown unless the
 * request passed `allowPartial: true`.
 *
 * @example
 * ```ts
 * import { ExponentialGraphQLError } from '@exponentialcms/client';
 *
 * try {
 *   await client.request('mutation { publishDraft(id: 1, version: 9) { status } }');
 * } catch (error) {
 *   if (error instanceof ExponentialGraphQLError && error.hasCode('FORBIDDEN')) {
 *     console.log('not allowed:', error.codes, error.data);
 *   }
 * }
 * ```
 */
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

/**
 * An HTTP status other than 2xx without a GraphQL answer to read (a proxy's error page, for example). `body` holds
 * the first 2000 characters of the answer.
 *
 * @example
 * ```ts
 * import { ExponentialHttpError } from '@exponentialcms/client';
 *
 * try {
 *   await client.request('{ siteaccess { name } }');
 * } catch (error) {
 *   if (error instanceof ExponentialHttpError && error.status === 502) {
 *     console.error('the site is behind a failing proxy:', error.body.slice(0, 200));
 *   }
 * }
 * ```
 */
export class ExponentialHttpError extends ExponentialError {
  readonly body: string;

  constructor(status: number, body: string, requestId?: string) {
    super('http', `HTTP ${status}`, { status, requestId });
    this.name = 'ExponentialHttpError';
    this.body = body;
  }
}

/**
 * HTTP 429 from the API's rate limit or from the request shield's budget. `retryAfterMs` is the server's
 * `Retry-After` in milliseconds, when it sent one. The client already waited and retried when the wait was at most
 * `maxDelayMs`; this error means it did not.
 *
 * @example
 * ```ts
 * import { ExponentialRateLimitError } from '@exponentialcms/client';
 *
 * try {
 *   await client.request('{ siteaccess { name } }');
 * } catch (error) {
 *   if (error instanceof ExponentialRateLimitError) {
 *     const wait = error.retryAfterMs ?? 60_000;
 *     setTimeout(() => void client.request('{ siteaccess { name } }'), wait);
 *   }
 * }
 * ```
 */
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
 * The request shield answered with its browser check (a 429 with the header `Request-Shield-Challenge`). A program
 * cannot solve it: exempt the API path from the check (`challenge-exempt /api/**`) or send a key the shield's rules
 * trust. Never retried.
 *
 * @example
 * ```ts
 * import { ExponentialShieldChallengeError } from '@exponentialcms/client';
 *
 * try {
 *   await client.request('{ siteaccess { name } }');
 * } catch (error) {
 *   if (error instanceof ExponentialShieldChallengeError) {
 *     console.error('ask the site to exempt /api/** from the browser check; request', error.requestId);
 *   }
 * }
 * ```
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

/**
 * No answer: the connection failed (DNS, TLS, reset). `cause` holds the runtime's error. Retried for queries.
 *
 * @example
 * ```ts
 * import { ExponentialNetworkError } from '@exponentialcms/client';
 *
 * try {
 *   await client.request('{ siteaccess { name } }');
 * } catch (error) {
 *   if (error instanceof ExponentialNetworkError) {
 *     console.error('the site cannot be reached:', error.cause);
 *   }
 * }
 * ```
 */
export class ExponentialNetworkError extends ExponentialError {
  constructor(cause: unknown) {
    super('network', `Network error: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'ExponentialNetworkError';
  }
}

/**
 * No answer within `timeoutMs` (one attempt; retries are not counted). Retried for queries.
 *
 * @example
 * ```ts
 * import { createClient, ExponentialTimeoutError } from '@exponentialcms/client';
 *
 * const quick = createClient({ url: 'https://www.example.com', timeoutMs: 2_000, retry: false });
 * try {
 *   await quick.request('{ siteaccess { name } }');
 * } catch (error) {
 *   if (error instanceof ExponentialTimeoutError) console.warn(error.message); // 'No answer within 2000 ms'
 * }
 * ```
 */
export class ExponentialTimeoutError extends ExponentialError {
  constructor(timeoutMs: number) {
    super('timeout', `No answer within ${timeoutMs} ms`);
    this.name = 'ExponentialTimeoutError';
  }
}

/**
 * The request was cancelled by the `signal` you passed (also while waiting between retries). `cause` holds the
 * signal's reason. Never retried.
 *
 * @example
 * ```ts
 * import { ExponentialAbortError } from '@exponentialcms/client';
 *
 * const controller = new AbortController();
 * const pending = client.request('{ siteaccess { name } }', undefined, { signal: controller.signal });
 * controller.abort('the visitor left');
 * await pending.catch((error) => {
 *   if (error instanceof ExponentialAbortError) console.log('cancelled:', error.cause);
 * });
 * ```
 */
export class ExponentialAbortError extends ExponentialError {
  constructor(cause?: unknown) {
    super('aborted', 'The request was aborted', { cause });
    this.name = 'ExponentialAbortError';
  }
}

/**
 * The answer is not a GraphQL answer: a 2xx without `data` or `errors` (an HTML login page, a misrouted request),
 * or a subscription event that is not JSON.
 *
 * @example
 * ```ts
 * import { ExponentialInvalidResponseError } from '@exponentialcms/client';
 *
 * try {
 *   await client.request('{ siteaccess { name } }');
 * } catch (error) {
 *   if (error instanceof ExponentialInvalidResponseError) {
 *     console.error('check the url: is /api/graphql routed to Exponential?', error.status);
 *   }
 * }
 * ```
 */
export class ExponentialInvalidResponseError extends ExponentialError {
  constructor(message: string, status?: number, requestId?: string) {
    super('invalid-response', message, { status, requestId });
    this.name = 'ExponentialInvalidResponseError';
  }
}
