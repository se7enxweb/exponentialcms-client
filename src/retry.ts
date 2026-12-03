/** Retries: exponential backoff with full jitter, capped, and the server's Retry-After when it sends one. */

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
 * The milliseconds of a Retry-After header: delay-seconds or an HTTP date (RFC 9110). undefined when absent or not
 * readable.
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

/** The wait before attempt `attempt` (1 = the first retry): full jitter over an exponential ceiling. */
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
