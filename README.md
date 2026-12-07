# @exponentialcms/client

[![CI](https://github.com/se7enxweb/exponentialcms-client/actions/workflows/ci.yml/badge.svg)](https://github.com/se7enxweb/exponentialcms-client/actions/workflows/ci.yml) [![License: MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later](https://img.shields.io/badge/license-MIT%20OR%20LGPL--2.1--or--later%20OR%20GPL--2.0--or--later-blue)](LICENSING.md)

The typed, dependency-free client for the GraphQL API of [Exponential](https://github.com/se7enxweb/exponential),
the maintained PHP CMS, for anyone building a front end, a build step, a worker or a script on top of an Exponential
site. It sends queries, mutations, uploads and subscriptions, returns cache tags and request ids with the data, signs
in with API keys or OAuth tokens, retries only what is safe, and runs wherever the standard `fetch` does: Node.js 20
and later, Bun, Deno, Cloudflare Workers and other edge runtimes, and modern browsers. ESM and CommonJS builds, strict
TypeScript types, no runtime dependencies.

## Install

> Not on npm yet: until the first release, install from GitHub with
> `npm i github:se7enxweb/exponentialcms-client` (see [installation](docs/installation.md)).

```bash
npm i @exponentialcms/client
```

No peer dependencies and no runtime dependencies. The server is Exponential 6.0.15 or later (main) with the GraphQL
API switched on in the siteaccess (`./console exp:graphql:enable --siteaccess=site --apply`); the full server
checklist is [docs/server-setup.md](docs/server-setup.md).

## Quick start

```ts
import { createClient, gql } from '@exponentialcms/client';

const client = createClient({ url: 'https://www.example.com', siteaccess: 'site' });

const About = gql<{ node: { name: string; url: string | null } | null }>`
  { node(urlAlias: "about") { name url } }
`;

const { node } = await client.request(About);
console.log(node?.name);

const result = await client.execute(About);
console.log(result.cacheTags);  // ['ez-all', 'c58', ...]: tag your cache
console.log(result.schemaHash); // regenerate your types when it changes
console.log(result.requestId);  // quote it when asking the site's administrators
```

No site at hand? `npm run build && npm run examples` runs 18 examples against a mock site.

### A whole site in five minutes

Exponential 6 with Velocity in a container, a React or Vue app on Vite, a typed query on the page:

```sh
# 1. Exponential 6 (Velocity, SQLite) in Docker, the GraphQL API switched on; prints the .env lines
npx github:se7enxweb/create-exponentialcms server

# 2. The app (--framework react or vue); --sdk-source github until the packages are on npm
npx github:se7enxweb/create-exponentialcms my-site --sdk-source github --framework react --url http://localhost:8080 --siteaccess site --yes

# 3. Run it, then open http://localhost:5173
cd my-site && npm install && npm run dev
```

The page shows the name of the site's front page and the content below it. The whole walk-through, React and Vue side
by side, with troubleshooting: [create-exponentialcms getting started](https://github.com/se7enxweb/create-exponentialcms/blob/main/docs/getting-started.md).

### Features

- **Queries and mutations** to `/api/graphql`, typed with `gql<Data, Variables>`, in the siteaccess you name
  (`X-Siteaccess`).
- **The whole answer**: data plus cache tags, schema hash, request id, response cache state and rate limit.
- **Sign-in** with a personal API key, a public read key or an OAuth token (refreshed once after a 401), or anonymous.
- **Retries that are safe**: queries on network errors, timeouts, 502/503/504 and short rate limits, with full-jitter
  backoff and `Retry-After`; mutations never, unless you ask.
- **Typed errors** for every failure, with the server's stable codes (`FORBIDDEN`, `NOT_FOUND`, `BAD_USER_INPUT` ...)
  and the request shield's browser check as an error of its own.
- **Persisted queries** by name or SHA-256, as cacheable `GET` requests.
- **Subscriptions** over Server-Sent Events, resuming with `Last-Event-ID`.
- **File uploads** as multipart requests: put a `File` or `Blob` in the variables.
- **Webhooks**: signature verification (HMAC-SHA-256, Web Crypto) and a framework-neutral receiver that purges the
  cache tags of each event, with de-duplication and a body size limit.
- **Web helpers**: draft preview routes, safe redirects, safe `<img>` attributes, CDN cache-tag headers for
  Cloudflare, Fastly, Netlify and Akamai, private answers.
- **Middleware** hooks for logging, tracing and metrics.
- **Timeouts and `AbortSignal`** on every request.


## API reference

Every export with its signature, description and an example: **[docs/api-reference.md](docs/api-reference.md)**
(generated from the TSDoc of the source with `npm run docs:api`). The main exports:

| Export | What it is |
|---|---|
| `createClient(options)`, `ExponentialClient` | the client: `request()`, `execute()`, `persisted()`, `subscribe()` |
| `gql` | a typed GraphQL document (`gql<Data, Variables>`) |
| `anonymous()`, `apiKey()`, `bearerToken()` | sign-in strategies |
| `ExponentialError` and its subclasses | typed errors (see [Errors](#errors)) |
| `parseCacheTags`, `tagsForEvent`, `CACHE_TAG_HEADER` | cache tags |
| `verifyWebhook`, `signWebhook`, `createWebhookReceiver` | webhooks |
| `readEventStream` | the Server-Sent Events reader under `subscribe()` |
| `extractFiles`, `multipartBody` | GraphQL multipart uploads |
| `createPreviewHandler`, `safeRedirectPath`, `imageAttributes`, `cdnCacheTagHeaders`, `applyCacheTags`, `makePrivate` | web helpers |

## Configuration

`createClient(options)`; every option with examples is in [docs/configuration.md](docs/configuration.md).

| Option | Type | Default | Description |
|---|---|---|---|
| `url` | `string` | (required) | The site (`https://www.example.com`) or the end point (`.../api/graphql`). |
| `siteaccess` | `string` | the siteaccess of the host | Sent as `X-Siteaccess` with every request. |
| `auth` | `AuthStrategy` | `anonymous()` | `anonymous()`, `apiKey()`, `bearerToken()` or your own. |
| `acceptLanguage` | `string` | none | The language of error messages. |
| `headers` | `Record<string, string>` | `{}` | Sent with every request. |
| `timeoutMs` | `number` | `30000` | Milliseconds one attempt may take; `0` is no limit. |
| `retry` | `RetryOptions \| false` | `{ attempts: 3, baseDelayMs: 250, maxDelayMs: 10000, retryMutations: false }` | Retries of queries; mutations are never retried unless `retryMutations`. |
| `fetch` | `FetchLike` | `globalThis.fetch` | The fetch to call. |
| `middleware` | `Middleware[]` | `[]` | Hooks around each attempt ([docs/middleware.md](docs/middleware.md)). |

## Errors

Every failure of a request is an `ExponentialError` with a `kind`, a `status` and the server's `requestId`; details
in [docs/errors-and-retries.md](docs/errors-and-retries.md).

| Class | `kind` | When | Retried (queries) |
|---|---|---|---|
| `ExponentialGraphQLError` | `graphql` | the answer has `errors` (codes such as `FORBIDDEN`, `NOT_FOUND`, `BAD_USER_INPUT`) | no |
| `ExponentialHttpError` | `http` | a non-2xx answer without a GraphQL body | 502, 503, 504 only |
| `ExponentialRateLimitError` | `rate-limited` | 429 from the API's rate limit or the request shield | when `Retry-After` is at most `maxDelayMs` |
| `ExponentialShieldChallengeError` | `shield-challenge` | the request shield's browser check | never |
| `ExponentialNetworkError` | `network` | no answer: DNS, TLS, connection reset | yes |
| `ExponentialTimeoutError` | `timeout` | no answer within `timeoutMs` | yes |
| `ExponentialAbortError` | `aborted` | your `signal` aborted | never |
| `ExponentialInvalidResponseError` | `invalid-response` | a 2xx that is not a GraphQL answer | no |

Programming mistakes throw synchronously: `TypeError` from `createClient` (no `url`, no `fetch`) and `apiKey` (not
`expk_`); `CacheTagOverflowError` and `BodyTooLargeError` (`RangeError`) from the web helpers.

## Runtime compatibility

| Runtime | Supported | Tested in CI |
|---|---|---|
| Node.js | 20, 22, 24 | yes (unit tests, examples, docs; runtime cases on 22) |
| Bun | 1.x | yes (runtime cases, Bun 1.4) |
| Deno | 2.x | yes (runtime cases, Deno 2.9) |
| Cloudflare Workers (workerd) | current | yes (runtime cases in workerd through Miniflare) |
| Vercel / Netlify edge, Deno Deploy | current | not tested in CI (same standard `fetch`, `FormData`, `AbortSignal` and Web Crypto as workerd and Deno) |
| Browsers | current Chrome, Firefox, Safari, Edge | not tested in CI (standard Web APIs only; the server needs CORS, see [docs/server-setup.md](docs/server-setup.md)) |
| TypeScript | 5.x (built with 5.9) | yes |
| Module formats | ESM and CommonJS, both typed | yes (publint, arethetypeswrong) |
| Exponential | 6.0.15 or later (main), GraphQL API switched on | contract tests against a demo site in a container |

The runtime cases ([test/runtime/cases.mjs](test/runtime/cases.mjs)) cover JSON queries, multipart uploads of `File`
and `Blob`, timeouts, `AbortSignal`, retries and subscriptions with reconnects, over real HTTP in each runtime.

## Security

- **The server decides**: every request runs as a user and the server applies that user's policies; the client cannot
  widen them. Anonymous by default.
- **Personal API keys (`expk_...`) stay on the server**: in server code, build steps and CI secrets, never in browser
  code, mobile bundles, `NEXT_PUBLIC_*` / `VITE_*` variables or a repository. A browser that needs a key uses a
  **public read key**; OAuth tokens in a browser belong to the signed-in user only.
- Credentials are sent only in `Authorization`, never in the address. Mutations are never retried unless you ask.
- Webhook secrets stay on the server; `verifyWebhook` checks the HMAC in constant time with a timestamp window.

The model and your part of it: [docs/security.md](docs/security.md).

## Related packages

- [@exponentialcms/query](https://github.com/se7enxweb/exponentialcms-query): typed content queries on top of this client
- [@exponentialcms/write](https://github.com/se7enxweb/exponentialcms-write): creating, updating and publishing content
- [@exponentialcms/richtext](https://github.com/se7enxweb/exponentialcms-richtext): rendering rich text fields
- [@exponentialcms/datatypes](https://github.com/se7enxweb/exponentialcms-datatypes): field values of every datatype
- [@exponentialcms/codegen](https://github.com/se7enxweb/exponentialcms-codegen): types generated from a site's schema
- [@exponentialcms/edge](https://github.com/se7enxweb/exponentialcms-edge): caching and purging at the edge
- [create-exponentialcms](https://github.com/se7enxweb/create-exponentialcms): a new site and front end in one command

## Documentation

Start at **[docs/README.md](docs/README.md)**: reading paths for beginners, framework developers, operations and
maintainers.

| | |
|---|---|
| [Getting started](docs/getting-started.md) | the first hour, step by step |
| [Installation](docs/installation.md) | npm, pnpm, Yarn, Bun, Deno; runtimes |
| [Configuration](docs/configuration.md) | every option, with type, default and example |
| [API reference](docs/api-reference.md) | every export, generated from the source |
| [Authentication](docs/authentication.md) | keys, tokens, refresh |
| [Errors and retries](docs/errors-and-retries.md) | every error and server code |
| [Caching](docs/caching.md) | cache tags, revalidation, CDNs |
| [SSR, SSG and the edge](docs/rendering-ssr-ssg-edge.md) | where to run queries |
| [Server set-up](docs/server-setup.md) | what the site needs |
| [Languages](docs/i18n.md) | translations and messages |
| [Testing](docs/testing.md) | the mock, contract tests |
| [Security](docs/security.md) | the model and your part |
| [Performance](docs/performance.md) | costs and rate limits |
| [Webhooks](docs/webhooks.md), [Subscriptions](docs/subscriptions.md), [Persisted queries](docs/persisted-queries.md), [Uploads](docs/uploads.md), [Middleware](docs/middleware.md), [Web helpers](docs/web-helpers.md) | deep dives |
| [Exponential background](docs/exponential-background.md) | the server this talks to |
| [Troubleshooting](docs/troubleshooting.md), [FAQ](docs/faq.md), [Glossary](docs/glossary.md) | help |
| [Upgrading](docs/upgrading.md), [Maintainers](docs/maintainers.md) | policy and development |
| [Examples](examples/README.md) | 18 runnable programs |

Exponential itself: [doc.exponential.earth](https://doc.exponential.earth/) and
[github.com/se7enxweb/exponential](https://github.com/se7enxweb/exponential).

## Contributing

Issues and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). The checks before a pull request:

```bash
npm ci
npm run lint && npm run typecheck && npm test && npm run build && npm run docs:check && npm run examples
```

Contract tests against a demo or test site (never production) and the release checklist: [docs/maintainers.md](docs/maintainers.md).

## License

Available under the MIT License, the GNU Lesser General Public License v2.1 or later, or the GNU General Public
License v2.0 or later, at your choice: `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`.

Copyright (c) 2026 7x (se7enx.com); Copyright (C) Exponential Foundation and 7x. See [LICENSING.md](LICENSING.md)
and the license texts [LICENSE-MIT](LICENSE-MIT), [LICENSE-LGPL-2.1-or-later](LICENSE-LGPL-2.1-or-later) and
[LICENSE-GPL-2.0-or-later](LICENSE-GPL-2.0-or-later).
