/**
 * The client: one object per site (and siteaccess), sending GraphQL requests to /api/graphql with the standard
 * fetch of the runtime (Node 20+, Bun, Deno, edge workers, browsers). No dependency.
 */

import { anonymous, type AuthStrategy } from './auth.js';
import { CACHE_TAG_HEADER, parseCacheTags } from './cache-tags.js';
import {
  ExponentialAbortError,
  ExponentialError,
  ExponentialGraphQLError,
  ExponentialHttpError,
  ExponentialInvalidResponseError,
  ExponentialNetworkError,
  ExponentialRateLimitError,
  ExponentialShieldChallengeError,
  ExponentialTimeoutError,
  type GraphQLErrorEntry,
} from './errors.js';
import { backoffDelay, parseRetryAfter, resolveRetryOptions, sleep, type ResolvedRetryOptions, type RetryOptions } from './retry.js';
import { readEventStream, type SubscribeOptions, type SubscriptionEvent } from './sse.js';
import { extractFiles, multipartBody } from './uploads.js';

/** A query text that carries the types of its answer and variables (see gql()). */
export type TypedDocument<TData = unknown, TVariables = Record<string, unknown>> = string & {
  readonly __exponentialData?: TData;
  readonly __exponentialVariables?: TVariables;
};

/** Gives a query text the types of its answer and its variables; the text is sent as it is. */
export function gql<TData = unknown, TVariables = Record<string, unknown>>(
  strings: TemplateStringsArray | string,
  ...values: unknown[]
): TypedDocument<TData, TVariables> {
  if (typeof strings === 'string') {
    return strings as TypedDocument<TData, TVariables>;
  }
  let text = strings[0] ?? '';
  values.forEach((value, i) => {
    text += String(value) + (strings[i + 1] ?? '');
  });
  return text as TypedDocument<TData, TVariables>;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** What a hook sees of a request before it is sent; it may change the headers. */
export interface RequestContext {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  /** The body: JSON, or the multipart form of a request with files. */
  body: string | FormData | undefined;
  attempt: number;
  operationName: string | undefined;
}

/** What a hook sees of an answer. */
export interface ResponseContext {
  request: RequestContext;
  status: number;
  headers: Headers;
  durationMs: number;
}

export interface Middleware {
  onRequest?(context: RequestContext): void | Promise<void>;
  onResponse?(context: ResponseContext): void | Promise<void>;
  onError?(error: ExponentialError, context: RequestContext): void | Promise<void>;
}

export interface ClientOptions {
  /** The address of the site (https://www.example.com) or of the end point itself (.../api/graphql). */
  url: string;
  /** The siteaccess to answer in (header X-Siteaccess); default: the one of the host. */
  siteaccess?: string;
  /** How requests sign in (default: anonymous). */
  auth?: AuthStrategy;
  /** The language of error messages (header Accept-Language). Content languages are a query argument. */
  acceptLanguage?: string;
  /** Headers sent with every request. */
  headers?: Record<string, string>;
  /** Milliseconds a request may take, retries not counted (default 30 000; 0: no limit). */
  timeoutMs?: number;
  /** Retries of failed queries (default: 3 attempts); false: none. */
  retry?: RetryOptions | false;
  /** The fetch to use (default: globalThis.fetch). */
  fetch?: FetchLike;
  /** Hooks around each request (logging, tracing, metrics). */
  middleware?: Middleware[];
}

export interface RequestOptions {
  signal?: AbortSignal;
  /** The operation to run when the document has several. */
  operationName?: string;
  /** Return an answer with errors instead of throwing (the errors are in `errors`). */
  allowPartial?: boolean;
  /** Headers of this request only. */
  headers?: Record<string, string>;
  /** Treat the request as a mutation (never retried unless retryMutations); default: read from the document. */
  mutation?: boolean;
  /** Send a query as GET (cacheable by proxies; the default for persisted queries). */
  method?: 'GET' | 'POST';
}

export interface RateLimitInfo {
  limit: number | undefined;
  remaining: number | undefined;
  resetSeconds: number | undefined;
}

export interface ClientResult<TData> {
  data: TData;
  errors: GraphQLErrorEntry[] | undefined;
  extensions: Record<string, unknown> | undefined;
  /** The purge tags of what the answer shows (header X-Exponential-Cache-Tags). */
  cacheTags: string[];
  /** The hash of the schema that answered (header X-GraphQL-Schema). */
  schemaHash: string | undefined;
  requestId: string | undefined;
  /** HIT, MISS or BYPASS: the server's response cache (persisted queries). */
  cacheState: string | undefined;
  rateLimit: RateLimitInfo;
  status: number;
}

const DEFAULT_TIMEOUT = 30_000;

export function endpointOf(url: string): string {
  const trimmed = url.replace(/\/+$/, '');
  return /\/api\/graphql$/.test(trimmed) ? trimmed : `${trimmed}/api/graphql`;
}

/** Whether a document's first operation is a mutation (comments and fragments before it are skipped). */
export function isMutationDocument(query: string): boolean {
  // strings and comments cannot hold an operation; then the top-level words outside braces are the definitions
  const text = query.replace(/"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"/g, '""').replace(/#[^\n\r]*/g, ' ');
  let depth = 0;
  let top = '';
  for (const char of text) {
    if (char === '{') {
      if (depth === 0) {
        top += ' { ';
      }
      depth++;
    } else if (char === '}') {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0) {
      top += char;
    }
  }
  const match = /(?:^|\s)(query\b|mutation\b|subscription\b|fragment\b|\{)/g;
  for (let m = match.exec(top); m; m = match.exec(top)) {
    if (m[1] !== 'fragment') {
      return m[1] === 'mutation';
    }
    // skip the fragment: its selection is the next top-level brace
    const brace = top.indexOf('{', match.lastIndex);
    if (brace < 0) {
      return false;
    }
    match.lastIndex = brace + 1;
  }
  return false;
}

function numberHeader(headers: Headers, name: string): number | undefined {
  const value = headers.get(name);
  return value !== null && /^\d+$/.test(value.trim()) ? Number(value) : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class ExponentialClient {
  readonly endpoint: string;
  private readonly options: ClientOptions;
  private readonly retry: ResolvedRetryOptions;
  private readonly fetchImpl: FetchLike;
  private readonly auth: AuthStrategy;

  constructor(options: ClientOptions) {
    if (!options.url) {
      throw new TypeError('createClient needs the url of the site');
    }
    this.options = options;
    this.endpoint = endpointOf(options.url);
    this.retry = resolveRetryOptions(options.retry);
    this.auth = options.auth ?? anonymous();
    const fetchImpl = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (!fetchImpl) {
      throw new TypeError('No fetch: pass options.fetch on a runtime without a global fetch');
    }
    this.fetchImpl = fetchImpl;
  }

  /** A copy of the client with other options (another siteaccess, other credentials). */
  with(options: Partial<ClientOptions>): ExponentialClient {
    return new ExponentialClient({ ...this.options, ...options });
  }

  /** Runs a query or a mutation and returns its data; throws on errors unless allowPartial. */
  async request<TData = unknown, TVariables extends Record<string, unknown> = Record<string, unknown>>(
    document: TypedDocument<TData, TVariables> | string,
    variables?: TVariables,
    options: RequestOptions = {},
  ): Promise<TData> {
    return (await this.execute<TData, TVariables>(document, variables, options)).data;
  }

  /** Runs a query or a mutation and returns the whole result: data, cache tags, schema hash, request id. */
  async execute<TData = unknown, TVariables extends Record<string, unknown> = Record<string, unknown>>(
    document: TypedDocument<TData, TVariables> | string,
    variables?: TVariables,
    options: RequestOptions = {},
  ): Promise<ClientResult<TData>> {
    const mutation = options.mutation ?? isMutationDocument(document);
    const body: Record<string, unknown> = { query: document };
    if (variables !== undefined) {
      body['variables'] = variables;
    }
    if (options.operationName !== undefined) {
      body['operationName'] = options.operationName;
    }
    const method = mutation ? 'POST' : (options.method ?? 'POST');
    return this.send<TData>(method, body, mutation, options);
  }

  /**
   * Runs a persisted query by its name or SHA-256 (stored on the server with exp:graphql:persist). A GET by default:
   * an anonymous GET is answered from the server's response cache before anything else runs.
   */
  async persisted<TData = unknown>(
    id: string,
    variables?: Record<string, unknown>,
    options: RequestOptions = {},
  ): Promise<ClientResult<TData>> {
    const body: Record<string, unknown> = { id };
    if (variables !== undefined) {
      body['variables'] = variables;
    }
    if (options.operationName !== undefined) {
      body['operationName'] = options.operationName;
    }
    return this.send<TData>(options.method ?? 'GET', body, options.mutation ?? false, options);
  }

  /**
   * Opens a subscription (graphql-sse, distinct connections, at /api/graphql/subscribe) and yields its events. It
   * reconnects with Last-Event-ID when the server ends a stream, so no event the journal still has is missed; stop
   * it with the signal or by leaving the loop.
   */
  async *subscribe<TData = unknown>(
    document: TypedDocument<TData> | string,
    variables?: Record<string, unknown>,
    options: SubscribeOptions = {},
  ): AsyncGenerator<SubscriptionEvent<TData>, void, undefined> {
    const url = `${this.endpoint}/subscribe`;
    let lastEventId = options.lastEventId;
    let failures = 0;
    let reauthenticated = false;
    // counts a failure and waits; false when the attempts are used up
    const backOff = async (): Promise<boolean> => {
      failures++;
      if (failures >= this.retry.attempts) {
        return false;
      }
      await sleep(backoffDelay(failures, this.retry), options.signal).catch(() => undefined);
      return true;
    };
    for (;;) {
      if (options.signal?.aborted) {
        return;
      }
      const headers: Record<string, string> = {
        ...this.baseHeaders(),
        ...(await this.auth.headers()),
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
        ...(lastEventId ? { 'Last-Event-ID': lastEventId } : {}),
      };
      const body = JSON.stringify(variables === undefined ? { query: document } : { query: document, variables });
      let response: Response;
      try {
        response = await this.fetchImpl(url, { method: 'POST', headers, body, ...(options.signal ? { signal: options.signal } : {}) });
      } catch (error) {
        if (options.signal?.aborted) {
          return;
        }
        if (await backOff()) {
          continue;
        }
        throw new ExponentialNetworkError(error);
      }
      if (!response.ok || !response.body) {
        if (response.status === 401 && !reauthenticated && this.auth.onUnauthorized && (await this.auth.onUnauthorized())) {
          reauthenticated = true;
          await response.body?.cancel().catch(() => undefined);
          continue;
        }
        const failure = await this.httpError(response);
        if (failure instanceof ExponentialRateLimitError) {
          const wait = failure.retryAfterMs ?? backoffDelay(failures + 1, this.retry);
          if (failures + 1 < this.retry.attempts && wait <= this.retry.maxDelayMs) {
            failures++;
            await sleep(wait, options.signal).catch(() => undefined);
            continue;
          }
        } else if (failure.kind === 'http' && [502, 503, 504].includes(failure.status ?? 0) && (await backOff())) {
          continue;
        }
        throw failure;
      }
      reauthenticated = false;
      const opened = Date.now();
      let received = 0;
      let completed = false;
      try {
        for await (const event of readEventStream(response.body, options.signal)) {
          received++;
          if (event.id) {
            lastEventId = event.id;
          }
          if (event.event === 'complete') {
            completed = true;
            break;
          }
          if (event.event !== 'next' || !event.data) {
            continue;
          }
          let payload: unknown;
          try {
            payload = JSON.parse(event.data);
          } catch {
            throw new ExponentialInvalidResponseError('A subscription event is not JSON', response.status);
          }
          if (!isRecord(payload)) {
            continue;
          }
          const errors = Array.isArray(payload['errors']) ? (payload['errors'] as GraphQLErrorEntry[]) : undefined;
          if (errors && errors.length > 0) {
            throw new ExponentialGraphQLError(errors, payload['data'], { status: response.status });
          }
          yield { id: event.id, data: payload['data'] as TData };
        }
      } catch (error) {
        if (error instanceof ExponentialError || options.signal?.aborted) {
          if (options.signal?.aborted) {
            return;
          }
          throw error;
        }
        // the connection dropped in the middle of the stream: open it again with Last-Event-ID
        if (options.reconnect !== false && (await backOff())) {
          continue;
        }
        throw new ExponentialNetworkError(error);
      }
      if (completed || options.reconnect === false || options.signal?.aborted) {
        return;
      }
      // a stream that ended at once without an event is a failure: back off, and give up after the retry attempts
      if (received === 0 && Date.now() - opened < 1000) {
        if (!(await backOff())) {
          throw new ExponentialInvalidResponseError('The subscription stream ended at once, again and again', response.status);
        }
      } else {
        failures = 0;
      }
    }
  }

  private baseHeaders(): Record<string, string> {
    const headers: Record<string, string> = { ...(this.options.headers ?? {}) };
    if (this.options.siteaccess) {
      headers['X-Siteaccess'] = this.options.siteaccess;
    }
    if (this.options.acceptLanguage) {
      headers['Accept-Language'] = this.options.acceptLanguage;
    }
    return headers;
  }

  private async send<TData>(method: 'GET' | 'POST', body: Record<string, unknown>, mutation: boolean, options: RequestOptions): Promise<ClientResult<TData>> {
    const attempts = mutation && !this.retry.retryMutations ? 1 : this.retry.attempts;
    let reauthenticated = false;
    for (let attempt = 1; ; attempt++) {
      const context = await this.requestContext(method, body, attempt, options);
      try {
        return await this.once<TData>(context, options);
      } catch (error) {
        const failure = error instanceof ExponentialError ? error : new ExponentialNetworkError(error);
        for (const middleware of this.options.middleware ?? []) {
          await middleware.onError?.(failure, context);
        }
        if (failure.status === 401 && !reauthenticated && this.auth.onUnauthorized && (await this.auth.onUnauthorized())) {
          reauthenticated = true;
          attempt--;
          continue;
        }
        const wait = this.retryWait(failure, attempt, attempts);
        if (wait === undefined) {
          throw failure;
        }
        await sleep(wait, options.signal).catch((reason: unknown) => {
          throw new ExponentialAbortError(reason);
        });
      }
    }
  }

  /** The wait before the next attempt, or undefined when the failure is final. */
  private retryWait(failure: ExponentialError, attempt: number, attempts: number): number | undefined {
    if (attempt >= attempts) {
      return undefined;
    }
    if (failure instanceof ExponentialRateLimitError) {
      const wait = failure.retryAfterMs ?? backoffDelay(attempt, this.retry);
      return wait <= this.retry.maxDelayMs ? wait : undefined;
    }
    if (failure.kind === 'network' || failure.kind === 'timeout' || (failure.kind === 'http' && [502, 503, 504].includes(failure.status ?? 0))) {
      return backoffDelay(attempt, this.retry);
    }
    return undefined;
  }

  private async requestContext(method: 'GET' | 'POST', body: Record<string, unknown>, attempt: number, options: RequestOptions): Promise<RequestContext> {
    const headers: Record<string, string> = {
      Accept: 'application/graphql-response+json, application/json',
      ...this.baseHeaders(),
      ...(await this.auth.headers()),
      ...(options.headers ?? {}),
    };
    let url = this.endpoint;
    let payload: string | FormData | undefined;
    if (method === 'GET') {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(body)) {
        params.set(key, typeof value === 'string' ? value : JSON.stringify(value));
      }
      url = `${url}?${params.toString()}`;
    } else {
      const { clone, files } = extractFiles(body['variables']);
      if (files.size > 0) {
        // multipart: fetch sets the Content-Type with its boundary
        payload = multipartBody({ ...body, variables: clone }, files);
      } else {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
      }
    }
    const context: RequestContext = {
      url,
      method,
      headers,
      body: payload,
      attempt,
      operationName: typeof body['operationName'] === 'string' ? body['operationName'] : undefined,
    };
    for (const middleware of this.options.middleware ?? []) {
      await middleware.onRequest?.(context);
    }
    return context;
  }

  private async once<TData>(context: RequestContext, options: RequestOptions): Promise<ClientResult<TData>> {
    if (options.signal?.aborted) {
      throw new ExponentialAbortError(options.signal.reason);
    }
    const timeoutMs = this.options.timeoutMs ?? DEFAULT_TIMEOUT;
    const controller = new AbortController();
    let timedOut = false;
    const timer = timeoutMs > 0 ? setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs) : undefined;
    const onAbort = (): void => controller.abort(options.signal?.reason);
    options.signal?.addEventListener('abort', onAbort, { once: true });
    const started = Date.now();
    let response: Response;
    let text: string;
    try {
      response = await this.fetchImpl(context.url, {
        method: context.method,
        headers: context.headers,
        ...(context.body === undefined ? {} : { body: context.body }),
        signal: controller.signal,
      });
      text = await response.text();
    } catch (error) {
      if (timedOut) {
        throw new ExponentialTimeoutError(timeoutMs);
      }
      if (options.signal?.aborted) {
        throw new ExponentialAbortError(options.signal.reason);
      }
      throw new ExponentialNetworkError(error);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      options.signal?.removeEventListener('abort', onAbort);
    }
    for (const middleware of this.options.middleware ?? []) {
      await middleware.onResponse?.({ request: context, status: response.status, headers: response.headers, durationMs: Date.now() - started });
    }
    return this.read<TData>(response, text, options);
  }

  private read<TData>(response: Response, text: string, options: RequestOptions): ClientResult<TData> {
    const headers = response.headers;
    const requestId = headers.get('X-Request-Id') ?? undefined;
    if (response.status === 429 && headers.has('Request-Shield-Challenge')) {
      throw new ExponentialShieldChallengeError(response.status, requestId);
    }
    let parsed: unknown;
    try {
      parsed = text === '' ? undefined : JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    if (response.status === 429) {
      throw new ExponentialRateLimitError(parseRetryAfter(headers.get('Retry-After')), requestId);
    }
    if (!isRecord(parsed) || (!('data' in parsed) && !('errors' in parsed))) {
      if (!response.ok) {
        throw new ExponentialHttpError(response.status, text.slice(0, 2000), requestId);
      }
      throw new ExponentialInvalidResponseError('The answer is not a GraphQL answer', response.status, requestId);
    }
    const errors = Array.isArray(parsed['errors']) && parsed['errors'].length > 0 ? (parsed['errors'] as GraphQLErrorEntry[]) : undefined;
    if (errors && !options.allowPartial) {
      throw new ExponentialGraphQLError(errors, parsed['data'], { status: response.status, requestId });
    }
    if (!response.ok && !errors) {
      throw new ExponentialHttpError(response.status, text.slice(0, 2000), requestId);
    }
    return {
      data: (parsed['data'] ?? null) as TData,
      errors,
      extensions: isRecord(parsed['extensions']) ? parsed['extensions'] : undefined,
      cacheTags: parseCacheTags(headers.get(CACHE_TAG_HEADER)),
      schemaHash: headers.get('X-GraphQL-Schema') ?? undefined,
      requestId,
      cacheState: headers.get('X-GraphQL-Cache') ?? undefined,
      rateLimit: {
        limit: numberHeader(headers, 'X-RateLimit-Limit'),
        remaining: numberHeader(headers, 'X-RateLimit-Remaining'),
        resetSeconds: numberHeader(headers, 'X-RateLimit-Reset'),
      },
      status: response.status,
    };
  }

  private async httpError(response: Response): Promise<ExponentialError> {
    const requestId = response.headers.get('X-Request-Id') ?? undefined;
    if (response.status === 429 && response.headers.has('Request-Shield-Challenge')) {
      return new ExponentialShieldChallengeError(response.status, requestId);
    }
    if (response.status === 429) {
      return new ExponentialRateLimitError(parseRetryAfter(response.headers.get('Retry-After')), requestId);
    }
    const text = await response.text().catch(() => '');
    try {
      const parsed: unknown = JSON.parse(text);
      if (isRecord(parsed) && Array.isArray(parsed['errors'])) {
        return new ExponentialGraphQLError(parsed['errors'] as GraphQLErrorEntry[], parsed['data'], { status: response.status, requestId });
      }
    } catch {
      // not JSON: an HTTP error below
    }
    return new ExponentialHttpError(response.status, text.slice(0, 2000), requestId);
  }
}

/** Creates a client for a site: `createClient({ url: 'https://www.example.com', siteaccess: 'site' })`. */
export function createClient(options: ClientOptions): ExponentialClient {
  return new ExponentialClient(options);
}
