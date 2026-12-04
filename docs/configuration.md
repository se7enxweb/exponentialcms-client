# Configuration reference

**What this is.** Every option of `@exponentialcms/client`, with its type, default and an example: the client
options, the retry options, the request options, the subscription options, the webhook receiver options, the preview
handler options and the cache-tag options. **When to use it.** Whenever you set an option and want to know exactly
what it does.

Quick example, a client with every client option set:

```ts
import { apiKey, createClient } from '@exponentialcms/client';

const client = createClient({
  url: 'https://www.example.com',            // required
  siteaccess: 'site',                        // X-Siteaccess
  auth: apiKey(process.env['EXPONENTIAL_API_KEY'] ?? 'expk_missing'),
  acceptLanguage: 'de-DE',                   // language of error messages
  headers: { 'X-Front-End': 'shop' },        // every request
  timeoutMs: 10_000,                         // per attempt
  retry: { attempts: 4, baseDelayMs: 200, maxDelayMs: 5_000, retryMutations: false },
  fetch: globalThis.fetch,                   // your own fetch
  middleware: [],                            // hooks
});
```

## Client options (`ClientOptions`)

Passed to `createClient(options)` and `client.with(partialOptions)`.

| Option | Type | Default | Description |
|---|---|---|---|
| `url` | `string` | (required) | The site (`https://www.example.com`) or the end point (`.../api/graphql`). Trailing slashes are removed. `createClient` throws `TypeError` without it. |
| `siteaccess` | `string` | the siteaccess of the host | Sent as `X-Siteaccess` with every request, subscriptions included. |
| `auth` | `AuthStrategy` | `anonymous()` | How requests sign in: `anonymous()`, `apiKey()`, `bearerToken()` or your own. See [authentication.md](authentication.md). |
| `acceptLanguage` | `string` | none (the siteaccess's language) | Sent as `Accept-Language`. Chooses the language of **error messages** only; content languages are a query argument. |
| `headers` | `Record<string, string>` | `{}` | Sent with every request. `X-Siteaccess`, `Accept-Language` and the auth headers are applied after them and win. |
| `timeoutMs` | `number` | `30000` | Milliseconds one attempt may take, reading the body included. `0` means no limit. Retries get a fresh timeout each. Not applied to subscriptions. |
| `retry` | `RetryOptions \| false` | `{ attempts: 3, baseDelayMs: 250, maxDelayMs: 10000, retryMutations: false }` | See [Retry options](#retry-options-retryoptions). `false` is one attempt. |
| `fetch` | `FetchLike` | `globalThis.fetch` | The fetch to call. `createClient` throws `TypeError` when neither exists. |
| `middleware` | `Middleware[]` | `[]` | Hooks around each attempt. See [middleware.md](middleware.md). |

Examples of single options:

```ts
import { createClient } from '@exponentialcms/client';

// the end point itself is fine too
createClient({ url: 'https://cms.example.com/api/graphql' });
// no timeout at all (a long export)
createClient({ url: 'https://cms.example.com', timeoutMs: 0 });
// no retries (a request that is already retried by a queue)
createClient({ url: 'https://cms.example.com', retry: false });
```

Header precedence, lowest first: the `Accept` header the client sets, `options.headers`, `X-Siteaccess` and
`Accept-Language`, the auth headers, then the request's own `headers` (from `RequestOptions`). Middleware runs last
and may change any of them.

## Retry options (`RetryOptions`)

| Option | Type | Default | Description |
|---|---|---|---|
| `attempts` | `number` | `3` | Attempts in all, the first included. Rounded down; at least 1. `1` means no retries. |
| `baseDelayMs` | `number` | `250` | The ceiling of the first backoff. The ceiling doubles each retry. |
| `maxDelayMs` | `number` | `10000` | The highest ceiling. A `Retry-After` longer than this is **not** waited for: the `ExponentialRateLimitError` is thrown at once. |
| `retryMutations` | `boolean` | `false` | Retry mutations too. Leave it off unless every mutation you send is safe to run twice. |

The wait before retry *n* is a random value between 0 and `min(maxDelayMs, baseDelayMs * 2^(n-1))` (full jitter); a
`429` with `Retry-After` waits exactly that long instead. The same attempts and delays apply to reconnecting
subscriptions.

```ts
import { createClient } from '@exponentialcms/client';

// a build step that should ride out a deploy of the CMS (up to ~30 s of 503s)
createClient({ url: 'https://cms.example.com', retry: { attempts: 8, baseDelayMs: 500, maxDelayMs: 8_000 } });
```

## Request options (`RequestOptions`)

The third argument of `request()`, `execute()` and `persisted()`.

| Option | Type | Default | Description |
|---|---|---|---|
| `signal` | `AbortSignal` | none | Cancels the request, and any wait between retries. Throws `ExponentialAbortError`. |
| `operationName` | `string` | none | The operation to run when the document has several. |
| `allowPartial` | `boolean` | `false` | Return data together with `errors` instead of throwing `ExponentialGraphQLError`. |
| `headers` | `Record<string, string>` | `{}` | Headers of this request only; they win over every client header. |
| `mutation` | `boolean` | read from the document | Treat the request as a mutation: `POST`, never retried unless `retryMutations`. |
| `method` | `'GET' \| 'POST'` | `POST` (`GET` for `persisted()`) | `GET` puts the query in the address (cacheable by proxies, visible in logs). In `request()` and `execute()` a mutation is always `POST`, whatever this says; `persisted()` uses `method` as given (default `GET`), so pass `method: 'POST'` for a persisted mutation. |

```ts
const controller = new AbortController();
setTimeout(() => controller.abort(), 2_000);
await client.execute('{ siteaccess { name } }', undefined, { signal: controller.signal, method: 'GET', headers: { 'X-Debug': '1' } });
```

## Subscription options (`SubscribeOptions`)

The third argument of `subscribe()`.

| Option | Type | Default | Description |
|---|---|---|---|
| `signal` | `AbortSignal` | none | Stops the subscription; the loop ends without an error. |
| `lastEventId` | `string` | none | Resume after this event (`Last-Event-ID`); the server sends what its journal still has. |
| `reconnect` | `boolean` | `true` | Open the stream again when the server ends it or the connection drops. `false`: one stream only. |

## Webhook receiver options (`WebhookReceiverOptions`)

Passed to `createWebhookReceiver(options)`.

| Option | Type | Default | Description |
|---|---|---|---|
| `secret` | `string` | (required) | The end point's signing secret. Throws `TypeError` when empty. |
| `invalidate` | `(tags, event) => void \| Promise<void>` | (required) | Drops the tags from your cache. Called once per new delivery with at least one tag. |
| `tagPrefix` | `string` | `''` | Put in front of every tag (several sites in one cache). |
| `onEvent` | `(event, info) => void \| Promise<void>` | none | Called after `invalidate`, with `{ name, tags, delivery }`. |
| `toleranceSeconds` | `number` | `300` | How far the timestamp may be from now. |
| `rememberDeliveries` | `number` | `1000` | Delivery ids remembered to drop repeats (per process). `0` remembers none. |
| `maxBodyBytes` | `number` | `1048576` | The largest body read; larger answers `413`. A positive integer. |

```ts
import { createWebhookReceiver } from '@exponentialcms/client';

createWebhookReceiver({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: (tags) => tags.forEach(revalidateTag),
  tagPrefix: 'blog:',
  rememberDeliveries: 5_000,
  maxBodyBytes: 256 * 1024,
});
```

## Webhook verification options (`VerifyWebhookOptions`)

| Option | Type | Default | Description |
|---|---|---|---|
| `secret` | `string` | (required) | The signing secret. |
| `timestamp` | `string \| null \| undefined` | (required) | The header `X-Exponential-Timestamp`. |
| `signature` | `string \| null \| undefined` | (required) | The header `X-Exponential-Signature` (`sha256=<hex>`). |
| `body` | `string \| Uint8Array` | (required) | The raw body, exactly as received. |
| `toleranceSeconds` | `number` | `300` | The replay window. |
| `now` | `number` | `Date.now()` | Now in milliseconds, for tests. |

## Preview handler options (`PreviewHandlerOptions`)

Passed to `createPreviewHandler(options)`; `cookieName` and `path` also to `createPreviewExitHandler(options)`.

| Option | Type | Default | Description |
|---|---|---|---|
| `client` | `Pick<ExponentialClient, 'request'>` | (required) | Checks the token with `preview(token:)`. Needs no sign-in. |
| `maxAgeSeconds` | `number` | `600` | Lifetime of the cookie (at least 1). The token's own expiry still applies. Throws `TypeError` when not finite. |
| `cookieName` | `string` | `exp_preview` | Letters, digits, `_` and `-` only. Use `__Host-exp_preview` on shared domains. |
| `secure` | `boolean` | `true` when the request is `https:` | The `Secure` flag. Set `true` behind a proxy that ends TLS. |
| `path` | `string` | `/` | The cookie's `Path`: an absolute path of letters, digits, `_ . / -`. |

## Cache-tag options (`ApplyCacheTagsOptions`)

Passed to `applyCacheTags(headers, tags, options)`.

| Option | Type | Default | Description |
|---|---|---|---|
| `cdn` | `CdnName` | `exponential` | `cloudflare`, `fastly`, `netlify`, `akamai` or `exponential`. |
| `prefix` | `string` | `''` | Put in front of every tag; letters, digits, `_ . -`. |
| `status` | `number` | `200` | The status of the answer; only 2xx answers are tagged. |
| `overflowCacheControl` | `string` | `no-store` | `Cache-Control` when the tags do not fit one header. |

## Image options

The third argument of `imageAttributes(image, alias, options)`.

| Option | Type | Default | Description |
|---|---|---|---|
| `srcSetAliases` | `string[]` | `[]` | Aliases for the `srcset`, each with its width. |
| `sizes` | `string` | none | The `sizes` attribute; set only when there is a `srcset`. |
| `alt` | `string` | `''` | The fallback when the image has no (or an empty) `alt`. |

## Environment variables

The client reads **no** environment variable by itself. The examples and these documents use these names by
convention; pass their values explicitly:

| Name | Holds |
|---|---|
| `EXPONENTIAL_URL` | the site address |
| `EXPONENTIAL_SITEACCESS` | the siteaccess |
| `EXPONENTIAL_API_KEY` | a personal API key (servers and CI only) |
| `EXPONENTIAL_WEBHOOK_SECRET` | a webhook end point's signing secret |

## Server-side settings

The client cannot change how the server behaves. The settings that decide what a client sees (rate limits, CORS,
introspection, persisted queries only, naming style) are listed in
[exponential-background.md](exponential-background.md#server-settings-that-matter-to-a-client).
