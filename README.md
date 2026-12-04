# @exponentialcms/client

The typed, dependency-free client for the GraphQL API of [Exponential](https://github.com/se7enxweb/exponential), the
maintained PHP CMS. It runs wherever the standard `fetch` does: Node.js 20 and later, Bun, Deno, Cloudflare Workers
and other edge runtimes, and modern browsers. ESM and CommonJS builds, strict TypeScript types, no runtime
dependencies.

> Status: 1.0.0, not published yet. The API may still change before the first release.

## What it does

- Sends queries and mutations to `/api/graphql` of a site, in the siteaccess you name.
- Signs in with a personal API key or an OAuth token (refreshed once after a 401), or not at all.
- Retries what is safe to retry (queries; never a mutation unless you ask), with backoff that honors `Retry-After`.
- Reports the server's stable error codes (`FORBIDDEN`, `NOT_FOUND`, `BAD_USER_INPUT`, `RATE_LIMITED` ...), and the
  request shield's browser check as an error of its own.
- Returns the **cache tags** of each answer, so you can tag your own cache and purge exactly what an event concerns.
- Runs persisted queries by name, as cacheable `GET` requests.
- Follows subscriptions over Server-Sent Events and resumes with `Last-Event-ID`.
- Verifies signed webhooks (HMAC-SHA-256, Web Crypto).

## Install

```bash
npm install @exponentialcms/client
```

## Quick start

```ts
import { createClient, gql } from '@exponentialcms/client';

const client = createClient({ url: 'https://www.example.com', siteaccess: 'site' });

const About = gql<{ node: { name: string; url: string | null } | null }>`
  { node(urlAlias: "about") { name url } }
`;

const { node } = await client.request(About);
console.log(node?.name);
```

`request()` returns the data. `execute()` returns the whole result:

```ts
const result = await client.execute(About);
result.data;        // the data
result.cacheTags;   // ['ez-all', 'c58', 'ct1', 's1', 'l60', 'pl2', 'p2', 'p60']
result.schemaHash;  // '19deb36636de': regenerate your types when it changes
result.requestId;   // quote it when asking the site's administrators
result.cacheState;  // 'HIT', 'MISS' or 'BYPASS' (persisted queries)
result.rateLimit;   // { limit: 120, remaining: 119, resetSeconds: 60 }
```

## Signing in

```ts
import { apiKey, bearerToken, createClient } from '@exponentialcms/client';

// a server or a build step: a personal API key with the scope graphql:read (graphql:write for mutations)
const server = createClient({ url, auth: apiKey(process.env.EXPONENTIAL_API_KEY!) });

// a visitor's OAuth token, refreshed when the server says it expired
const member = createClient({ url, auth: bearerToken(() => session.accessToken, () => session.refresh()) });
```

Never ship a personal API key to a browser: anybody can read it there. Anonymous reads need no key; they read what
the role Anonymous allows in the siteaccess.

## Errors

```ts
import { ExponentialGraphQLError, ExponentialRateLimitError } from '@exponentialcms/client';

try {
  await client.request(query, variables);
} catch (error) {
  if (error instanceof ExponentialGraphQLError && error.hasCode('NOT_FOUND')) {
    // ...
  } else if (error instanceof ExponentialRateLimitError) {
    console.log('try again in', error.retryAfterMs, 'ms');
  }
}
```

| Error | When |
|---|---|
| `ExponentialGraphQLError` | the answer has `errors` (`codes`, `hasCode()`, partial `data`) |
| `ExponentialRateLimitError` | 429 from the API's rate limit or the request shield (`retryAfterMs`) |
| `ExponentialShieldChallengeError` | the request shield asks for a browser check (exempt the API path, or send a key) |
| `ExponentialHttpError` | another HTTP status without a GraphQL answer |
| `ExponentialNetworkError`, `ExponentialTimeoutError`, `ExponentialAbortError` | no answer |

Pass `allowPartial: true` to get an answer with errors instead of an exception.

## Cache tags and revalidation

Every answer of a query names the purge tags of what it shows (header `X-Exponential-Cache-Tags`). When content
changes, a webhook or a subscription event tells you the object, its nodes and their parents; `tagsForEvent()` turns
that into the tags to purge:

```ts
// Next.js: tag the fetch ...
const result = await client.execute(query);           // result.cacheTags
// ... and in the route that receives the webhook
import { verifyWebhook, tagsForEvent, type WebhookPayload } from '@exponentialcms/client';

export async function POST(request: Request) {
  const body = await request.text();
  const check = await verifyWebhook({
    secret: process.env.EXPONENTIAL_WEBHOOK_SECRET!,
    timestamp: request.headers.get('X-Exponential-Timestamp'),
    signature: request.headers.get('X-Exponential-Signature'),
    body,
  });
  if (!check.ok) return new Response(check.reason, { status: 401 });
  const payload = JSON.parse(body) as WebhookPayload;
  for (const tag of tagsForEvent(payload.data.contentEvent)) revalidateTag(tag);
  return new Response(null, { status: 204 });
}
```

## Web routes, images and CDN tags

For frameworks that hand a route a Web Request (React Router, SolidStart, Qwik City, Fresh, Hono, Workers):

```ts
import { createPreviewHandler, createPreviewExitHandler, previewTokenFromRequest, cdnCacheTagHeaders, imageAttributes } from '@exponentialcms/client';

export const preview = createPreviewHandler({ client });       // GET /api/preview?token=...&to=/path
export const exitPreview = createPreviewExitHandler();          // GET /api/preview/exit?to=/path
const token = previewTokenFromRequest(request);                 // the draft while the cookie is there

const result = await client.execute(PAGE_QUERY);
const headers = cdnCacheTagHeaders(result.cacheTags, 'cloudflare'); // { 'Cache-Tag': 'c12,l70,...' }
const img = imageAttributes(article.image, 'medium', { srcSetAliases: ['medium', 'large'], sizes: '50vw' });
```

| Helper | What it does |
|---|---|
| `createPreviewHandler({ client })` | checks a preview token with the site, keeps it in an HttpOnly cookie, redirects to a path of this site only; `no-store` |
| `createPreviewExitHandler()` | drops the cookie and redirects |
| `previewTokenFromRequest(request)`, `readCookie(header, name)` | the token of the cookie (well-formed tokens only) |
| `safeRedirectPath(to)` | a path on this site, never another host (dot segments, backslashes and control characters refused) |
| `safeImageUrl(url)`, `imageAttributes(image, alias, options)` | `<img>` attributes of an image alias with a srcset; `javascript:` and `data:` never pass |
| `cdnCacheTagHeaders(tags, cdn, prefix?)` | `Cache-Tag` (Cloudflare), `Surrogate-Key` (Fastly), `Netlify-Cache-Tag`, `Edge-Cache-Tag` (Akamai), or `X-Exponential-Cache-Tags` |

- **Behind a proxy that ends TLS**, the request your route sees is `http:`, so pass `secure: true` to
  `createPreviewHandler`, or the cookie goes out without `Secure`.
- **Cookie tossing:** on a site whose sibling subdomains you do not control, name the cookie `__Host-exp_preview`
  (`cookieName` of both handlers and `previewTokenFromRequest`): browsers then accept it only with `Secure`, `Path=/`
  and no `Domain`, so another subdomain cannot plant one.
- A token the site refuses answers 401; a site that cannot be asked (network, 5xx, rate limit) answers 503.
- Tags are never cut. When a page shows more tags than one CDN header can carry (about 16 KB; Akamai: 128 characters
  per tag), `cdnCacheTagHeaders` throws `CacheTagOverflowError`: send that page with a short `max-age` instead.
- `safeImageUrl` returns a URL, not HTML: set it as an attribute through your framework, which escapes it.

For adapters that write the headers of a page themselves:

| Helper | What it does |
|---|---|
| `applyCacheTags(headers, tags, { cdn, prefix, status, overflowCacheControl })` | merges the tags of each query into the CDN's tag header; leaves private answers, answers with `Set-Cookie` (made private) and non-2xx answers untagged; set Cache-Control before, never after; on overflow (remembered for the rest of the answer) drops the tags and every CDN cache header and sets `no-store` (or your value) |
| `makePrivate(headers)` | `private, no-store`, no `CDN-Cache-Control`, `Cloudflare-CDN-Cache-Control`, `Vercel-CDN-Cache-Control`, `Netlify-CDN-Cache-Control`, `Surrogate-Control`, `Edge-Control`, `X-Accel-Expires`, no tag header, `Vary: Cookie`: for previews and signed-in pages |
| `readBodyLimited(request, limitBytes)` | the body as bytes, at most `limitBytes` (declared or streamed); `BodyTooLargeError` beyond |

The webhook receiver verifies the signature over the exact bytes received and refuses bodies over `maxBodyBytes`
(default 1 MB) with 413.

## Persisted queries

```ts
const articles = await client.persisted('articles', { limit: 10 });   // GET /api/graphql?id=articles&variables=...
```

## Subscriptions

```ts
for await (const event of client.subscribe<{ contentPublished: { objectId: number } }>(
  'subscription { contentPublished(classes: ["ng_article"]) { objectId } }',
)) {
  console.log(event.data.contentPublished.objectId);
}
```

The server ends a stream after a few minutes; the client opens it again with `Last-Event-ID`, so nothing the event
journal still has is lost. Stop it with an `AbortSignal` (`{ signal }`) or by leaving the loop.

## Options

| Option | Default | |
|---|---|---|
| `url` | | the site (`https://www.example.com`) or the end point (`.../api/graphql`) |
| `siteaccess` | the host's | sent as `X-Siteaccess` |
| `auth` | `anonymous()` | `apiKey()`, `bearerToken()` or your own `AuthStrategy` |
| `acceptLanguage` | | the language of error messages |
| `headers` | | sent with every request |
| `timeoutMs` | `30000` | per attempt; `0` for none |
| `retry` | `{ attempts: 3, baseDelayMs: 250, maxDelayMs: 10000, retryMutations: false }` | `false` for none |
| `fetch` | `globalThis.fetch` | |
| `middleware` | | `onRequest`, `onResponse`, `onError` hooks (tracing, logging) |

## Documentation

- [docs/events-and-revalidation.md](docs/events-and-revalidation.md): the event names, cache tags, webhooks.
- [docs/server-setup.md](docs/server-setup.md): what the site needs (GraphQL on, CORS, keys).
- The GraphQL API of Exponential: `doc/eng-us/features/6.0/graphql.md` in the kernel repository.

## Development

```bash
npm ci
npm run lint && npm run typecheck && npm test && npm run build
EXPONENTIAL_CONTRACT_URL=https://demo.example.com npm run test:contract   # a demo or test site, never production
```

## License

GNU General Public License v2.0 or (at your option) any later version. Copyright (C) Exponential Foundation and 7x.
