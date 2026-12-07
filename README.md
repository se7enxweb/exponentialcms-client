# @exponentialcms/client

[![CI](https://github.com/se7enxweb/exponentialcms-client/actions/workflows/ci.yml/badge.svg)](https://github.com/se7enxweb/exponentialcms-client/actions/workflows/ci.yml) [![License: MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later](https://img.shields.io/badge/license-MIT%20OR%20LGPL--2.1--or--later%20OR%20GPL--2.0--or--later-blue)](LICENSING.md) ![npm: not published yet](https://img.shields.io/badge/npm-not%20published%20yet-lightgrey)

The typed, dependency-free client for the GraphQL API of [Exponential](https://github.com/se7enxweb/exponential),
the maintained PHP CMS. It runs wherever the standard `fetch` does: Node.js 20 and later, Bun, Deno, Cloudflare
Workers and other edge runtimes, and modern browsers. ESM and CommonJS builds, strict TypeScript types, no runtime
dependencies.

> Status: 1.0.0, not published to npm yet. Install from GitHub until then (see [installation](docs/installation.md)).

## 5-minute Hello World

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

## 30-second quick start

```bash
npm install @exponentialcms/client
```

```ts
import { createClient, gql } from '@exponentialcms/client';

const client = createClient({ url: 'https://www.example.com', siteaccess: 'site' });

const About = gql<{ node: { name: string; url: string | null } | null }>`
  { node(urlAlias: "about") { name url } }
`;

const { node } = await client.request(About);
console.log(node?.name);

const result = await client.execute(About);
result.cacheTags;   // ['ez-all', 'c58', 'ct1', 's1', 'l60', 'pl2', 'p2', 'p60']: tag your cache
result.schemaHash;  // '19deb36636de': regenerate your types when it changes
result.requestId;   // quote it when asking the site's administrators
```

No site at hand? `npm run build && npm run examples` runs 18 examples against a mock site.

## Features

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

## Compatibility

| | Supported | Tested in CI |
|---|---|---|
| Node.js | 20, 22, 24 | yes |
| Bun, Deno 2, Cloudflare Workers, Vercel / Netlify edge, Deno Deploy, browsers | current versions | no (standard Web APIs only) |
| TypeScript | 5.x (built with 5.9) | yes |
| Module formats | ESM and CommonJS, both typed | yes (`npm pack --dry-run`) |
| Exponential | 6.0 and later, GraphQL API switched on | contract tests against the `edge` demo image |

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
| [Languages](docs/i18n.md) | translations and messages |
| [Testing](docs/testing.md) | the mock, contract tests |
| [Security](docs/security.md) | the model and your part |
| [Performance](docs/performance.md) | costs and rate limits |
| [Webhooks](docs/webhooks.md), [Subscriptions](docs/subscriptions.md), [Persisted queries](docs/persisted-queries.md), [Uploads](docs/uploads.md), [Middleware](docs/middleware.md), [Web helpers](docs/web-helpers.md) | deep dives |
| [Exponential background](docs/exponential-background.md) | the server this talks to |
| [Troubleshooting](docs/troubleshooting.md), [FAQ](docs/faq.md), [Glossary](docs/glossary.md) | help |
| [Upgrading](docs/upgrading.md), [Maintainers](docs/maintainers.md) | policy and development |
| [Examples](examples/README.md) | 18 runnable programs |

## Development

```bash
npm ci
npm run lint && npm run typecheck && npm test && npm run build && npm run docs:check && npm run examples
EXPONENTIAL_CONTRACT_URL=https://demo.example.com npm run test:contract   # a demo or test site, never production
```

See [docs/maintainers.md](docs/maintainers.md).

## License

Available under the MIT License, the GNU Lesser General Public License v2.1 or later, or the GNU General Public
License v2.0 or later, at your choice: `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`.

Copyright (c) 2026 7x (se7enx.com); Copyright (C) Exponential Foundation and 7x. See [LICENSING.md](LICENSING.md)
and the license texts [LICENSE-MIT](LICENSE-MIT), [LICENSE-LGPL-2.1-or-later](LICENSE-LGPL-2.1-or-later) and
[LICENSE-GPL-2.0-or-later](LICENSE-GPL-2.0-or-later).
