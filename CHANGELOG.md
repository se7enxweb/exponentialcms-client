# Changelog

## 1.0.0 (not released yet)

- Updated: `verifyWebhook()` (and so `createWebhookReceiver()`) accepts a signature header with two values
  (`sha256=<new>, sha256=<old>`), as the server sends during the grace period of a secret rotation; either one matching
  the secret is enough.
- Updated: `tagsForEvent()` also returns `p<parent>`, `p<node>` of the event's paths and `dq` for content events, and
  takes the server's own `purgeTags` (and `objectIds` of a migration summary): subtree lists and search answers are
  purged too. A `ping` gives no tags. `ContentEvent` has `objectIds` and `purgeTags`.
- Added: `RequestOptions.meta`, labels for middleware only (such as the component that asked); middleware sees them
  as `context.meta` in `onRequest`, `onResponse` and `onError`. They are never sent to the server.
- Updated: documentation: a guide per topic (getting started, installation, configuration, authentication, errors and
  retries, caching, SSR/SSG/edge, languages, testing, security, performance, troubleshooting, FAQ, upgrading,
  maintainers, glossary), deep dives, an API reference generated from TSDoc with an example for every export, and
  18 runnable examples against a mock site; CI type-checks every code block of the documentation and runs the
  examples.
- Added: `applyCacheTags()`, `makePrivate()`, `readBodyLimited()`, `CDN_CACHE_CONTROL_HEADERS`; the webhook receiver verifies over the
  raw bytes and limits the body (`maxBodyBytes`, 413).
- Added: web route helpers: `createPreviewHandler()`, `createPreviewExitHandler()`, `previewTokenFromRequest()`, `safeRedirectPath()`,
  `safeImageUrl()`, `imageAttributes()`, `cdnCacheTagHeaders()` (Cloudflare, Fastly, Netlify, Akamai).
- Added: `createClient()` with siteaccesses (`X-Siteaccess`), API keys, OAuth bearer tokens with refresh on 401,
  timeouts, `AbortSignal`, retries with backoff that honor `Retry-After` (queries only, unless asked), middleware.
- Added: `execute()` returns the data with the cache tags, schema hash, request id, response cache state and rate
  limit headers of the answer; `persisted()` runs persisted queries by name or SHA-256.
- Added: typed errors with the server's stable codes; the request shield's browser check is reported as such.
- Added: `subscribe()` over Server-Sent Events (graphql-sse) with `Last-Event-ID` resumption.
- Added: files (Blob, File) in the variables of a mutation go out as a multipart request (GraphQL multipart
  request specification), for `uploadImage` and file fields.
- Added: `createWebhookReceiver()` and `webhookResponse()`: a framework-neutral receiver of the webhooks for any route
  that gets a Web Request (Nuxt, Astro, Remix, Hono, Workers).
- Added: `verifyWebhook()` and `signWebhook()` (HMAC-SHA-256 with Web Crypto), `tagsForEvent()`, `sdkEventName()`.
