# FAQ

**What this is.** Short answers to the questions people ask most about `@exponentialcms/client`. **When to use it.**
Before opening an issue.

Quick example: *Can I use it without TypeScript?* Yes:

```js
import { createClient } from '@exponentialcms/client';
const client = createClient({ url: 'https://www.example.com' });
console.log(await client.request('{ siteaccess { name } }'));
```

**Do I need Apollo, urql or graphql-request?**
No. The client is a complete GraphQL client for Exponential with no dependencies. You can still use those libraries
against `/api/graphql`; you then lose the cache tags, the typed errors and the Exponential-specific helpers.

**Does it cache answers?**
No. It hands you `cacheTags` so your framework, KV store or CDN can cache and purge precisely. See
[caching.md](caching.md).

**Does it parse or validate my queries?**
No. It sends the text as written. The server validates against the schema. Use `@exponentialcms/codegen` for types
and a contract test for validation.

**Why does `request()` throw when only one field failed?**
To make errors impossible to miss. Use `allowPartial: true` or `execute()` with it to get data and errors together.

**Why was my mutation not retried?**
A mutation that timed out may have run; sending it again could create a duplicate. Set `retryMutations: true` only
for idempotent mutations.

**Can a browser use an API key?**
Only a public read key. Never a personal key. See [authentication.md](authentication.md).

**How do I get the cache tags in a browser?**
The site must expose the headers (CORS `ExposedHeaders[]`).

**Is it safe to share one client between requests?**
Yes, when its credentials are not per visitor. A client is immutable; `with()` returns a new one.

**How do I read several siteaccesses?**
One client per siteaccess, or `client.with({ siteaccess })`.

**How do I know when to regenerate my types?**
When `result.schemaHash` differs from the hash your types were generated for.

**What is the difference between `persisted()` and `request()`?**
`persisted()` sends a stored query's id (by default as `GET`), which the server can answer from its response cache.
`request()` sends the query text (by default as `POST`), never cached by the server.

**Can I use WebSockets for subscriptions?**
The client speaks SSE, which works with PHP-FPM and Velocity alike. A `graphql-ws` client can use the WebSocket end
point on Velocity.

**Does it work with Next.js, Nuxt, Astro, SvelteKit ...?**
Yes, anywhere `fetch` exists. The framework packages (`@exponentialcms/next` and others) add framework-specific
glue on top of this client.

**Which Exponential versions are supported?**
Exponential 6.0 and later, with the GraphQL API switched on.

**Where are the server's docs?**
`doc/eng-us/features/6.0/graphql.md` in the Exponential repository. The essentials are in
[exponential-background.md](exponential-background.md).

**Is it free?**
Yes: MIT, GNU LGPL v2.1 or later, or GNU GPL v2.0 or later, at your choice (see [LICENSING.md](../LICENSING.md)).
