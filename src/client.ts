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

/**
 * A query text that carries the types of its answer and of its variables, so `request()` and `execute()` return
 * typed data. At run time it is a plain string: the types exist only for the compiler.
 *
 * @example
 * ```ts
 * import type { TypedDocument } from '@exponentialcms/client';
 *
 * const About: TypedDocument<{ node: { name: string } | null }, { alias: string }> =
 *   'query About($alias: String) { node(urlAlias: $alias) { name } }';
 * const data = await client.request(About, { alias: 'about' });
 * data.node?.name; // string | undefined
 * ```
 */
export type TypedDocument<TData = unknown, TVariables = Record<string, unknown>> = string & {
  readonly __exponentialData?: TData;
  readonly __exponentialVariables?: TVariables;
};

/**
 * Gives a query text the types of its answer and its variables. The text is sent exactly as written; interpolated
 * values are joined in as text (use GraphQL variables for values, never interpolation of user input).
 *
 * @param strings - The template, or a plain string.
 * @param values - Interpolated values, joined into the text with `String()`.
 * @returns The text, typed as a {@link TypedDocument}.
 *
 * @example
 * ```ts
 * import { gql } from '@exponentialcms/client';
 *
 * interface Data { node: { name: string; url: string | null } | null }
 * interface Variables { alias: string }
 *
 * const Page = gql<Data, Variables>`
 *   query Page($alias: String) { node(urlAlias: $alias) { name url } }
 * `;
 * const { node } = await client.request(Page, { alias: 'about' });
 * ```
 */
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

/**
 * The fetch function the client calls: the runtime's `fetch`, or one of your own (a mock in tests, a fetch with a
 * proxy agent, a fetch that records requests).
 *
 * @example
 * ```ts
 * import { createClient, type FetchLike } from '@exponentialcms/client';
 *
 * const logged: FetchLike = async (input, init) => {
 *   const started = Date.now();
 *   const response = await fetch(input, init);
 *   console.log(init.method, input, response.status, Date.now() - started, 'ms');
 *   return response;
 * };
 * const client = createClient({ url: 'https://www.example.com', fetch: logged });
 * ```
 */
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/**
 * What a hook sees of a request before it is sent. `onRequest` may change `headers`; the client sends what the
 * context holds after every hook ran.
 *
 * @example
 * ```ts
 * import type { Middleware, RequestContext } from '@exponentialcms/client';
 *
 * const addTrace: Middleware = {
 *   onRequest(context: RequestContext) {
 *     context.headers['traceparent'] = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
 *     console.log(context.method, context.operationName, 'attempt', context.attempt);
 *   },
 * };
 * ```
 */
export interface RequestContext {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  /** The body: JSON, or the multipart form of a request with files. */
  body: string | FormData | undefined;
  attempt: number;
  operationName: string | undefined;
  /**
   * `RequestOptions.meta` of this request, for middleware only (never sent to the server); absent when the request
   * had none.
   */
  meta?: Readonly<Record<string, string>>;
}

/**
 * What a hook sees of an answer: the request it belongs to, the HTTP status, the headers, and how long it took.
 *
 * @example
 * ```ts
 * import type { Middleware } from '@exponentialcms/client';
 *
 * const timing: Middleware = {
 *   onResponse({ request, status, durationMs, headers }) {
 *     console.log(request.operationName, status, `${durationMs} ms`, headers.get('X-GraphQL-Cache'));
 *   },
 * };
 * ```
 */
export interface ResponseContext {
  request: RequestContext;
  status: number;
  headers: Headers;
  durationMs: number;
  /** The same as `request.meta`: `RequestOptions.meta` of the request, never sent to the server. */
  meta?: Readonly<Record<string, string>>;
}

/**
 * Hooks around each request, for logging, tracing and metrics. Every hook is optional and may be async. They run
 * in the order of `ClientOptions.middleware`, once per attempt (a request retried twice calls `onRequest` three
 * times). `onError` sees every failure before the client decides whether to retry it.
 *
 * @example
 * ```ts
 * import { createClient, type Middleware } from '@exponentialcms/client';
 *
 * const report: Middleware = {
 *   onError(error, context) {
 *     console.error(`${context.operationName ?? 'query'} failed: ${error.kind} (request ${error.requestId ?? '-'})`);
 *   },
 * };
 * const client = createClient({ url: 'https://www.example.com', middleware: [report] });
 * ```
 */
export interface Middleware {
  onRequest?(context: RequestContext): void | Promise<void>;
  onResponse?(context: ResponseContext): void | Promise<void>;
  onError?(error: ExponentialError, context: RequestContext): void | Promise<void>;
}

/**
 * The options of {@link createClient}. Only `url` is required. See docs/configuration.md for every option with
 * its default and an example.
 *
 * @example
 * ```ts
 * import { apiKey, createClient, type ClientOptions } from '@exponentialcms/client';
 *
 * const options: ClientOptions = {
 *   url: 'https://www.example.com',
 *   siteaccess: 'site',
 *   auth: apiKey(process.env['EXPONENTIAL_API_KEY'] ?? 'expk_missing'),
 *   acceptLanguage: 'de-DE',
 *   headers: { 'X-Front-End': 'shop' },
 *   timeoutMs: 10_000,
 *   retry: { attempts: 4, baseDelayMs: 200, maxDelayMs: 5_000 },
 * };
 * const client = createClient(options);
 * ```
 */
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

/**
 * Options of one request: `request()`, `execute()` and `persisted()` take them as their third argument.
 *
 * @example
 * ```ts
 * const controller = new AbortController();
 * const result = await client.execute('query Menu { siteaccess { name } }', undefined, {
 *   signal: controller.signal, // cancel it
 *   operationName: 'Menu',     // the operation to run when the document has several
 *   method: 'GET',             // a query in the address (cacheable by proxies)
 *   headers: { 'X-Debug': '1' },
 *   allowPartial: true,        // return data together with errors instead of throwing
 *   meta: { component: 'Menu' }, // seen by middleware (devtools), never sent
 * });
 * ```
 */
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
  /**
   * Labels for middleware only, such as the component that asked (`{ component: 'ArticleList' }`). Middleware sees
   * them as `context.meta`; they are never sent to the server.
   */
  meta?: Record<string, string>;
}

/**
 * The rate limit headers of an answer (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`); a
 * field is `undefined` when the header was missing or not a whole number.
 *
 * @example
 * ```ts
 * const { rateLimit } = await client.execute('{ siteaccess { name } }');
 * if (rateLimit.remaining !== undefined && rateLimit.remaining < 10) {
 *   console.warn(`only ${rateLimit.remaining} of ${rateLimit.limit} requests left for ${rateLimit.resetSeconds} s`);
 * }
 * ```
 */
export interface RateLimitInfo {
  limit: number | undefined;
  remaining: number | undefined;
  resetSeconds: number | undefined;
}

/**
 * The whole result of a request, as {@link ExponentialClient.execute} returns it: the data and what the headers of
 * the answer said.
 *
 * @example
 * ```ts
 * const result = await client.execute<{ node: { name: string } | null }>('{ node(urlAlias: "about") { name } }');
 * result.data.node?.name;  // the data
 * result.cacheTags;        // ['ez-all', 'c58', 'ct1', ...]: tag your cache with them
 * result.schemaHash;       // '50c68965a5da': regenerate types when it changes
 * result.requestId;        // quote it when reporting a problem
 * result.cacheState;       // 'HIT' | 'MISS' | 'BYPASS' | undefined
 * result.rateLimit;        // { limit, remaining, resetSeconds }
 * result.status;           // 200
 * ```
 */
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

/**
 * The GraphQL end point of a site address: `https://www.example.com` becomes `https://www.example.com/api/graphql`;
 * an address that already ends in `/api/graphql` (with or without a trailing slash) is kept.
 *
 * @param url - The site or the end point.
 * @returns The end point without a trailing slash.
 *
 * @example
 * ```ts
 * import { endpointOf } from '@exponentialcms/client';
 *
 * endpointOf('https://www.example.com');               // 'https://www.example.com/api/graphql'
 * endpointOf('https://www.example.com/api/graphql/');  // 'https://www.example.com/api/graphql'
 * ```
 */
export function endpointOf(url: string): string {
  const trimmed = url.replace(/\/+$/, '');
  return /\/api\/graphql$/.test(trimmed) ? trimmed : `${trimmed}/api/graphql`;
}

/**
 * Whether a document's first operation is a mutation. Comments, strings and fragments before it are skipped. The
 * client uses it to send mutations as `POST` and never retry them unless asked.
 *
 * @param query - A GraphQL document.
 *
 * @example
 * ```ts
 * import { isMutationDocument } from '@exponentialcms/client';
 *
 * isMutationDocument('{ node(id: 2) { name } }');                        // false
 * isMutationDocument('mutation { publishDraft(id: 1, version: 2) { status } }'); // true
 * isMutationDocument('fragment F on Content { name } mutation M { a }');  // true
 * ```
 */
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

/**
 * The client of one site and siteaccess. Make it with {@link createClient}; it is immutable and safe to share
 * between requests (keep one per site and siteaccess, or one per signed-in visitor for OAuth tokens).
 *
 * - `request()` returns the data and throws on errors.
 * - `execute()` returns the whole {@link ClientResult}.
 * - `persisted()` runs a persisted query by name or SHA-256.
 * - `subscribe()` follows a subscription over Server-Sent Events.
 * - `with()` returns a copy with other options.
 *
 * @throws TypeError when `url` is missing, or when the runtime has no global fetch and none was passed.
 *
 * @example
 * ```ts
 * import { createClient, gql } from '@exponentialcms/client';
 *
 * const client = createClient({ url: 'https://www.example.com', siteaccess: 'site' });
 * const german = client.with({ siteaccess: 'ger' });
 *
 * const { node } = await client.request(gql<{ node: { name: string } | null }>`{ node(urlAlias: "about") { name } }`);
 * const full = await german.execute('{ siteaccess { name languages } }');
 * console.log(node?.name, full.cacheTags, client.endpoint);
 * ```
 */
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
    // called as a plain function, never as a method of the client: workerd (Cloudflare Workers) refuses a fetch
    // called with another `this` ("Illegal invocation"), and so does a runtime's own fetch passed as options.fetch
    this.fetchImpl = (input, init) => fetchImpl(input, init);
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
      ...(options.meta === undefined ? {} : { meta: Object.freeze({ ...options.meta }) }),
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
      await middleware.onResponse?.({
        request: context,
        status: response.status,
        headers: response.headers,
        durationMs: Date.now() - started,
        ...(context.meta === undefined ? {} : { meta: context.meta }),
      });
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

/**
 * Creates a client for a site. Only `url` is required; everything else has a safe default (anonymous, the
 * host's siteaccess, 30 s timeout, 3 attempts for queries, none for mutations).
 *
 * @param options - See {@link ClientOptions}.
 * @returns A new {@link ExponentialClient}.
 *
 * @example
 * ```ts
 * import { apiKey, createClient } from '@exponentialcms/client';
 *
 * // a public page, anonymous
 * const site = createClient({ url: 'https://www.example.com', siteaccess: 'site' });
 *
 * // a build step with a key (never ship a key to a browser)
 * const build = createClient({
 *   url: 'https://www.example.com',
 *   auth: apiKey(process.env['EXPONENTIAL_API_KEY'] ?? 'expk_missing'),
 * });
 * ```
 */
export function createClient(options: ClientOptions): ExponentialClient {
  return new ExponentialClient(options);
}
