# SSR, SSG and the edge

**What this is.** How to use `@exponentialcms/client` when pages are rendered per request on a server (SSR), built
ahead of time (SSG), or rendered at the edge (Workers, edge functions), and in the browser. **When to use it.**
Choosing where your queries run, and setting up each place correctly.

Quick example, one client module shared by every page of a server-rendered app:

```ts
// lib/exponential.ts
import { createClient } from '@exponentialcms/client';

export const exponential = createClient({
  url: process.env['EXPONENTIAL_URL'] ?? 'https://www.example.com',
  siteaccess: process.env['EXPONENTIAL_SITEACCESS'] ?? 'site',
});
```

## Where queries can run

| Where | Credentials it may hold | Cache with | Typical framework |
|---|---|---|---|
| browser | none, a visitor's OAuth token, or a public read key | the browser's memory | any SPA, React Native |
| server, per request (SSR) | API keys, forwarded visitor tokens | an application cache tagged with `cacheTags`, a CDN | Next.js, Nuxt, Remix, SvelteKit, Express |
| build step (SSG) | API keys | the built files themselves | Astro, Eleventy, Gatsby, Next.js `generateStaticParams` |
| edge (Workers, edge functions) | API keys as secrets of the platform | the platform's cache or KV | Cloudflare Workers, Vercel Edge, Netlify Edge, Deno Deploy |

## Server-side rendering

- **One client per site and siteaccess, created once** at module level. It holds no per-request state and is safe to
  share.
- **Per-visitor credentials** get their own client per request: `exponential.with({ auth: bearerToken(token) })`.
  Never store a visitor's client in a module variable.
- **Pass the request's abort signal** so a visitor who leaves stops the query:

```ts
import { gql } from '@exponentialcms/client';

const Page = gql<{ node: { name: string } | null }, { alias: string }>`
  query Page($alias: String) { node(urlAlias: $alias) { name } }
`;

export async function render(incoming: Request): Promise<Response> {
  const alias = new URL(incoming.url).pathname.slice(1);
  const result = await client.execute(Page, { alias }, { signal: incoming.signal });
  if (!result.data.node) return new Response('Not found', { status: 404 });
  return new Response(`<h1>${escapeHtml(result.data.node.name)}</h1>`, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, s-maxage=300' },
  });
}
declare function escapeHtml(text: string): string;
```

- **Tag the page for the CDN** with every query's `cacheTags` (`applyCacheTags`), and purge from a webhook route. See
  [caching.md](caching.md).
- **Previews** make the page private (`makePrivate`). See [web-helpers.md](web-helpers.md#preview-routes).
- **Rate limits**: every anonymous request from your server counts against your server's IP address
  (`RateLimitAnonymous`, 120 per minute). Use a key, a cache, or persisted queries (cheap and cached on the server);
  see [performance.md](performance.md).

## Static site generation

- Build with an API key that has `graphql:read` and the owner's read policies: a build should see exactly what
  visitors see, so give the key's owner the policies of *Anonymous*, not an editor's.
- **List all pages** with `children(parentId: <root>, depth: <n>)` and cursors (`first`/`after`) to walk more than
  100 items:

```ts
import { gql } from '@exponentialcms/client';

interface AllPagesData {
  children: { edges: { node: { urlAlias: string | null } }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
}
const AllPages = gql<AllPagesData, { after: string | null }>`
  query AllPages($after: String) {
    children(parentId: 2, depth: 10, first: 100, after: $after) {
      edges { node { urlAlias } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const aliases: string[] = [];
let after: string | null = null;
for (;;) {
  const { children }: AllPagesData = await client.request(AllPages, { after });
  aliases.push(...children.edges.map((e) => e.node.urlAlias).filter((a): a is string => a !== null));
  if (!children.pageInfo.hasNextPage) break;
  after = children.pageInfo.endCursor;
}
```

- **Rebuild on change**: point a webhook at your host's build hook, or at a small route that verifies the signature
  and then triggers the build (never expose an unsigned build hook as the webhook URL: anybody could trigger builds).
- **Incremental rebuilds**: use `tagsForEvent` to find which pages to rebuild, if your generator supports it.
- **Builds and retries**: a CMS deploy during your build answers 503 for a few seconds; raise `retry.attempts`.

## The edge

The client uses only `fetch`, Web Streams, `AbortController`, `TextEncoder`/`TextDecoder` and Web Crypto. It runs
unchanged on Cloudflare Workers, Vercel and Netlify edge functions and Deno Deploy.

```ts
// a Cloudflare Worker (module syntax)
import { createClient } from '@exponentialcms/client';

interface Env { EXPONENTIAL_URL: string }

export default {
  async fetch(incoming: Request, env: Env): Promise<Response> {
    const client = createClient({ url: env.EXPONENTIAL_URL, siteaccess: 'site' });
    const { data, cacheTags } = await client.execute<{ siteaccess: { name: string } }>('{ siteaccess { name } }', undefined, { signal: incoming.signal });
    return Response.json(data, { headers: { 'Cache-Tag': cacheTags.join(',') } });
  },
};
```

- Secrets (API keys, webhook secrets) come from the platform's secret store (`env` on Workers), never from the bundle.
- Creating a client per request is cheap (no connection, no state). Keep one per isolate if you prefer.
- Edge isolates are short-lived: the webhook receiver's duplicate memory lasts only as long as the isolate.
- For a complete edge cache with tag purging, see `@exponentialcms/edge`.

## The browser

```ts
import { createClient } from '@exponentialcms/client';

const browserClient = createClient({ url: 'https://cms.example.com', siteaccess: 'site' }); // anonymous
```

- The site must allow your origin (CORS) and **expose** the headers you read, or `cacheTags`, `schemaHash` and
  `requestId` come back empty. See [exponential-background.md](exponential-background.md#cors-for-browsers-on-another-host).
- Never a personal API key. A public read key or a visitor's OAuth token only.
- Subscriptions in the browser need a token (anonymous subscriptions are off by default).

## Choosing between them

| Content changes | Visitors | Choose |
|---|---|---|
| rarely, many pages | many | SSG with webhook-triggered rebuilds |
| often | many | SSR (or edge) with a tagged CDN cache and webhook purges |
| per visitor (accounts, drafts) | any | SSR with the visitor's token, private answers |
| live (dashboards) | few | browser or server with `subscribe()` |
