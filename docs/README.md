# Documentation of @exponentialcms/client

**What this is.** The map of every page about `@exponentialcms/client`, the typed, dependency-free client for the
GraphQL API of Exponential, with reading paths for each kind of reader. **When to use it.** Start here.

Quick example:

```ts
import { createClient } from '@exponentialcms/client';

const client = createClient({ url: 'https://www.example.com', siteaccess: 'site' });
console.log(await client.request('{ siteaccess { name } }'));
```

## Start here

| You are | Read, in this order |
|---|---|
| **new to Exponential or to this package** | [getting-started.md](getting-started.md), [exponential-background.md](exponential-background.md), [examples 01 to 05](../examples/README.md), [glossary.md](glossary.md) |
| **a framework developer** (Next.js, Nuxt, Astro, Remix, SvelteKit, Workers) | [rendering-ssr-ssg-edge.md](rendering-ssr-ssg-edge.md), [caching.md](caching.md), [webhooks.md](webhooks.md), [web-helpers.md](web-helpers.md), [authentication.md](authentication.md), [testing.md](testing.md) |
| **operations** (deploying, monitoring, the CMS side) | [server-setup.md](server-setup.md), [security.md](security.md), [performance.md](performance.md), [troubleshooting.md](troubleshooting.md), [errors-and-retries.md](errors-and-retries.md) |
| **a maintainer** of this package | [maintainers.md](maintainers.md), [api-reference.md](api-reference.md), [upgrading.md](upgrading.md), [testing.md](testing.md) |

## All pages

### Guides

| Page | What it covers |
|---|---|
| [getting-started.md](getting-started.md) | the first hour, step by step |
| [installation.md](installation.md) | npm, pnpm, Yarn, Bun, Deno; runtimes; module formats; TypeScript settings |
| [configuration.md](configuration.md) | every option of every function, with type, default and example |
| [authentication.md](authentication.md) | anonymous, API keys, public read keys, OAuth tokens, refresh, custom strategies |
| [errors-and-retries.md](errors-and-retries.md) | every error class and server code, retries, timeouts, cancelling |
| [caching.md](caching.md) | cache tags, revalidation, persisted queries, CDN headers |
| [rendering-ssr-ssg-edge.md](rendering-ssr-ssg-edge.md) | server rendering, static builds, edge runtimes, browsers |
| [i18n.md](i18n.md) | content languages, siteaccesses, error message languages |
| [testing.md](testing.md) | the mock, simulating failures, contract tests |
| [security.md](security.md) | the model, what the package does, what you must do |
| [performance.md](performance.md) | costs, rate limits, the checklist |

### Deep dives

| Page | What it covers |
|---|---|
| [events-and-revalidation.md](events-and-revalidation.md) | the event journal and how changes reach a front end |
| [webhooks.md](webhooks.md) | set-up, request format, verification, the receiver, recipes |
| [subscriptions.md](subscriptions.md) | the protocol, resuming, stopping, rights and limits |
| [persisted-queries.md](persisted-queries.md) | storing, calling, caching, locking down |
| [uploads.md](uploads.md) | multipart requests and server checks |
| [middleware.md](middleware.md) | hooks, ordering, recipes |
| [web-helpers.md](web-helpers.md) | previews, redirects, images, CDN headers, body limits |
| [server-setup.md](server-setup.md) | the checklist for the site's administrators |

### Reference

| Page | What it covers |
|---|---|
| [api-reference.md](api-reference.md) | every export, generated from the source's TSDoc |
| [exponential-background.md](exponential-background.md) | the server: end point, keys, siteaccesses, content model, datatypes, cache tags, events, webhooks |
| [glossary.md](glossary.md) | the terms these pages use |
| [troubleshooting.md](troubleshooting.md) | symptom, cause, fix |
| [faq.md](faq.md) | short answers |
| [upgrading.md](upgrading.md) | versions, deprecation policy, upgrading |
| [maintainers.md](maintainers.md) | architecture, build, CI, adding features, releasing |

## Conventions of these pages

- Every TypeScript block is compiled in CI against the built package. Short blocks use a few ambient names
  (`client`, `request`, `url`, `session`, `revalidateTag`) declared in `scripts/doc-globals.d.ts`; everything else
  they use is imported or declared in the block.
- Examples use `https://www.example.com` for a site and `expk_...` placeholders for keys. Never paste a real key into
  an issue or a document.
