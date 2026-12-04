/** Retries: exponential backoff with full jitter, capped, and the server's Retry-After when it sends one. */

/**
 * How the client retries failed queries: exponential backoff with full jitter, capped at `maxDelayMs`, and the
 * server's `Retry-After` when it sends one. Pass `retry: false` to switch retries off.
 *
 * @example
 * ```ts
 * import { createClient, type RetryOptions } from '@exponentialcms/client';
 *
 * const retry: RetryOptions = { attempts: 5, baseDelayMs: 200, maxDelayMs: 8_000, retryMutations: false };
 * const client = createClient({ url: 'https://www.example.com', retry });
 * ```
 */
export interface RetryOptions {
  /** Attempts in all, the first one included (default 3; 1 switches retries off). */
  attempts?: number;
  /** The first backoff in milliseconds (default 250). */
  baseDelayMs?: number;
  /** The longest backoff in milliseconds (default 10 000); a longer Retry-After is not waited for but thrown. */
  maxDelayMs?: number;
  /** Retry mutations too (default false: a mutation that may have run is never sent twice). */
  retryMutations?: boolean;
}

export interface ResolvedRetryOptions {
  attempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  retryMutations: boolean;
}

export function resolveRetryOptions(options: RetryOptions | false | undefined): ResolvedRetryOptions {
  if (options === false) {
    return { attempts: 1, baseDelayMs: 0, maxDelayMs: 0, retryMutations: false };
  }
  return {
    attempts: Math.max(1, Math.floor(options?.attempts ?? 3)),
    baseDelayMs: Math.max(0, options?.baseDelayMs ?? 250),
    maxDelayMs: Math.max(0, options?.maxDelayMs ?? 10_000),
    retryMutations: options?.retryMutations ?? false,
  };
}

/**
 * The milliseconds of a `Retry-After` header: delay-seconds or an HTTP date (RFC 9110). `undefined` when absent or
 * not readable; a date in the past gives 0.
 *
 * @param value - The header value.
 * @param now - Now in milliseconds (for tests).
 *
 * @example
 * ```ts
 * import { parseRetryAfter } from '@exponentialcms/client';
 *
 * parseRetryAfter('120');   // 120000
 * parseRetryAfter('Wed, 21 Oct 2015 07:28:00 GMT', Date.parse('Wed, 21 Oct 2015 07:27:00 GMT')); // 60000
 * parseRetryAfter(null);    // undefined
 * ```
 */
export function parseRetryAfter(value: string | null | undefined, now: number = Date.now()): number | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) {
    return undefined;
  }
  return Math.max(0, date - now);
}

/**
 * The wait before retry number `attempt` (1 is the first retry): a random value between 0 and
 * `min(maxDelayMs, baseDelayMs * 2^(attempt - 1))` ("full jitter").
 *
 * @param attempt - 1 for the first retry.
 * @param options - The resolved retry options.
 * @param random - A random source in [0, 1) (for tests).
 *
 * @example
 * ```ts
 * import { backoffDelay } from '@exponentialcms/client';
 *
 * const options = { attempts: 4, baseDelayMs: 250, maxDelayMs: 10_000, retryMutations: false };
 * backoffDelay(1, options, () => 1);  // 250: the ceiling of the first retry
 * backoffDelay(3, options, () => 1);  // 1000
 * backoffDelay(3, options);           // somewhere between 0 and 1000
 * ```
 */
export function backoffDelay(attempt: number, options: ResolvedRetryOptions, random: () => number = Math.random): number {
  const ceiling = Math.min(options.maxDelayMs, options.baseDelayMs * 2 ** Math.max(0, attempt - 1));
  return Math.round(random() * ceiling);
}

/** Waits `ms`, or rejects at once when the signal aborts. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
