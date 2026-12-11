# Changelog

## 1.0.3 (2026-12-10)

- Updated: Published from GitHub Actions with npm provenance: the package page on npmjs.com links the commit
  and the workflow run that built this version. The code is the same as in 1.0.2.

## 1.0.2 (2026-12-09)

The GitHub tag v1.0.1 of this package (and its GitHub release) was never published to npm: the Release
workflow refused it, because the README still said the package was not on npm and the CHANGELOG had no 1.0.1
section. 1.0.2 is the first version on npm; it holds everything v1.0.1 did.

The first release on npm. The GitHub tag v1.0.0 marks an earlier state of this work and was never published
to npm; everything since the start of the package is listed here.

- Updated: The license expression is `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`, in that order everywhere.
  LICENSING.md explains the choice, the texts are in the root (LICENSE-*) and in LICENSES/ with REUSE.toml, so
  GitHub and npm both detect the licenses.
- Added: CONTRIBUTING.md, and the release workflow: a tag `v<version>` on main publishes the package to npm with
  provenance after the release gates (metadata, license, docs, npm pack contents, publint, Are the types wrong?).
- Updated: The client calls fetch as a plain function, so requests work in workerd (Cloudflare Workers), which
  refused the method call with Illegal invocation; `readEventStream()` yields no event after its signal aborted, even
  from a chunk that holds several (Bun).
- Added: runtime cases (`test/runtime/cases.mjs`) that CI runs in Node.js, Bun, Deno and workerd: multipart File
  and Blob uploads, timeouts and AbortSignal, Server-Sent Events resumed with Last-Event-ID.
- Updated: CI runs the runtime cases in Node.js, Bun, Deno and workerd on every push, and the release gates block a
  failing run. The live case asks for the root node with `node(id: 2)`, the argument a real site accepts.
- Updated: The README follows the common layout of the @exponentialcms packages (install, quick start, API
  reference, configuration, errors, runtime compatibility with what CI really runs, security, related packages);
  docs/api-reference.md is regenerated from the current source.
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
