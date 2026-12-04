# Getting started

**What this is.** A guided first hour with `@exponentialcms/client`: from an empty project to typed queries, cache
tags, errors and a webhook. **When to use it.** You know TypeScript and have an Exponential site (or just want to try
the mock). Each step builds on the previous one; stop whenever you have what you need.

Quick example, the whole idea in six lines:

```ts
import { createClient, gql } from '@exponentialcms/client';

const client = createClient({ url: 'https://www.example.com', siteaccess: 'site' });
const Home = gql<{ node: { name: string } | null }>`{ node(urlAlias: "/") { name } }`;
const { node } = await client.request(Home);
console.log(node?.name);
```

## Before you start

| You need | Why | Check |
|---|---|---|
| Node.js 20 or later (or Bun, Deno, a Worker, a modern browser) | the client uses the standard `fetch`, `AbortController`, Web Crypto | `node --version` |
| An Exponential 6 site with the GraphQL API on in a siteaccess | the client talks to `/api/graphql` | `curl -s https://<host>/api/graphql -H 'Content-Type: application/json' -d '{"query":"{siteaccess{name}}"}'` |
| (optional) a personal API key with `graphql:read` | server-side reads with an editor's rights, code generation | My account > API access on the site |

No site yet? Every step below also works against the mock site of [`examples/_mock`](../examples/_mock/site.ts);
see [testing.md](testing.md).

## Step 1: install

```bash
npm install @exponentialcms/client
```

Other package managers and runtimes: [installation.md](installation.md).

## Step 2: the first query

```ts
import { createClient } from '@exponentialcms/client';

const client = createClient({ url: 'https://www.example.com', siteaccess: 'site' });
const data = await client.request<{ siteaccess: { name: string; languages: string[] } }>(
  '{ siteaccess { name languages } }',
);
console.log(data.siteaccess.languages); // ['eng-US']
```

- `url` is the site; the client appends `/api/graphql`.
- `siteaccess` is sent as `X-Siteaccess`. Leave it out to use the siteaccess of the host.
- No `auth` means anonymous: the request reads what the role *Anonymous* may read.

## Step 3: type your queries

`gql` attaches the types of the answer and the variables to the text:

```ts
import { gql } from '@exponentialcms/client';

interface ArticleData {
  node: { name: string; published: string | null; url: string | null } | null;
}
interface ArticleVariables {
  alias: string;
}

const Article = gql<ArticleData, ArticleVariables>`
  query Article($alias: String) {
    node(urlAlias: $alias) { name published url }
  }
`;

const { node } = await client.request(Article, { alias: 'fitness/ten-minutes-of-mobility' });
if (node) console.log(node.name, node.published);
```

Writing these interfaces by hand is fine for a few queries. For a whole site, generate them from the site's classes
with `@exponentialcms/codegen`.

## Step 4: fields of a content class

Every class is its own GraphQL type. Read its fields with an inline fragment on the class identifier (or its
`pascal` name, depending on the site's naming style):

```ts
import { gql } from '@exponentialcms/client';

const Page = gql<{
  node: { name: string; title?: string; intro?: { html: string } } | null;
}>`
  {
    node(urlAlias: "fitness/ten-minutes-of-mobility") {
      name
      ... on ng_article { title intro { html } }
    }
  }
`;
const page = await client.request(Page);
```

## Step 5: lists

```ts
import { gql } from '@exponentialcms/client';

const Latest = gql<
  { children: { totalCount: number; nodes: { name: string; url: string | null }[] } },
  { parent: number }
>`
  query Latest($parent: Int!) {
    children(parentId: $parent, classes: ["ng_article"], depth: 3, sortField: PUBLISHED, sortOrder: DESC, limit: 10) {
      totalCount
      nodes { name url }
    }
  }
`;
const latest = await client.request(Latest, { parent: 2 });
console.log(`${latest.children.nodes.length} of ${latest.children.totalCount}`);
```

Lists return 25 items unless you ask (at most 100). Cursor pagination (`first`/`after`) is in
[exponential-background.md](exponential-background.md#lists-and-pagination).

## Step 6: the whole result

`request()` returns the data. `execute()` returns everything the answer's headers said too:

```ts
import { gql } from '@exponentialcms/client';

const Latest = gql<{ children: { nodes: { name: string }[] } }, { parent: number }>`
  query Latest($parent: Int!) { children(parentId: $parent, limit: 10) { nodes { name } } }
`;
const result = await client.execute(Latest, { parent: 2 });
console.log(result.cacheTags);  // ['ez-all', 'pl2', 'c312', 'l868', ...]
console.log(result.schemaHash); // '50c68965a5da'
console.log(result.requestId);  // quote it when something goes wrong
```

## Step 7: handle errors

```ts
import { ExponentialError, ExponentialGraphQLError } from '@exponentialcms/client';

try {
  await client.request('query Latest($parent: Int!) { children(parentId: $parent) { nodes { name } } }', { parent: 2 });
} catch (error) {
  if (error instanceof ExponentialGraphQLError) {
    console.error('the server refused the query:', error.codes);
  } else if (error instanceof ExponentialError) {
    console.error(`${error.kind}: ${error.message} (request ${error.requestId ?? '-'})`);
  } else {
    throw error;
  }
}
```

Queries are already retried on network errors, timeouts, 502/503/504 and short rate limits. Details:
[errors-and-retries.md](errors-and-retries.md).

## Step 8: sign in on the server

```ts
import { apiKey, createClient } from '@exponentialcms/client';

const server = createClient({
  url: 'https://www.example.com',
  auth: apiKey(process.env['EXPONENTIAL_API_KEY'] ?? 'expk_missing'),
});
```

Never in a browser. Visitors sign in with OAuth tokens: [authentication.md](authentication.md).

## Step 9: cache and revalidate

Store each answer under its `cacheTags`; when Exponential sends a webhook, purge the tags of the event:

```ts
import { createWebhookReceiver, webhookResponse } from '@exponentialcms/client';

const receive = createWebhookReceiver({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: (tags) => tags.forEach(revalidateTag),
});
export async function POST(incoming: Request): Promise<Response> {
  return webhookResponse(await receive(incoming));
}
```

The whole loop: [caching.md](caching.md) and [webhooks.md](webhooks.md).

## Where next

| You want to | Read |
|---|---|
| render pages on a server, at build time or at the edge | [rendering-ssr-ssg-edge.md](rendering-ssr-ssg-edge.md) |
| live updates in a dashboard | [subscriptions.md](subscriptions.md) |
| upload files | [uploads.md](uploads.md) |
| show drafts to editors | [web-helpers.md](web-helpers.md#preview-routes) |
| test without a site | [testing.md](testing.md) |
| every option | [configuration.md](configuration.md) |
| every export | [api-reference.md](api-reference.md) |
| copy-paste programs | [examples/](../examples/README.md) |
