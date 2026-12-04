# Caching and revalidation

**What this is.** How to cache Exponential's answers in your application or CDN and purge exactly what changed: cache
tags, persisted queries and the server's response cache, the CDN header helpers, and the webhook-driven purge.
**When to use it.** Any front end that should not ask the CMS on every page view.

Quick example, tag an answer and purge it by event:

```ts
import { createWebhookReceiver } from '@exponentialcms/client';

const result = await client.execute('{ node(urlAlias: "about") { name } }');
// store result.data under result.cacheTags, e.g. fetch(..., { next: { tags: result.cacheTags } }) in Next.js

const receive = createWebhookReceiver({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: (tags) => tags.forEach(revalidateTag), // c58, l60, pl2 ...
});
```

## The three caches

| Cache | Where | Keyed by | Purged by |
|---|---|---|---|
| the server's response cache | the Exponential host | the raw request and the caller's rights | any publish, a class change, `ResponseCacheTtl` (a day) |
| your application's cache | your server, a KV store, Next.js | your keys, **tagged** with `cacheTags` | webhooks or subscription events, via `tagsForEvent` |
| a CDN | in front of your pages | the page address, **tagged** with a CDN tag header | the CDN's purge API, called from your webhook route |

The client itself caches **nothing**. It hands you the information to cache correctly.

## Cache tags

Every answer of a query carries `X-Exponential-Cache-Tags`; `ClientResult.cacheTags` has them parsed:

| Tag | Named for |
|---|---|
| `ez-all` | every answer |
| `c<object>` | a content object in the answer |
| `ct<class>`, `s<section>` | its class, its section |
| `l<node>` | the location it was reached by |
| `pl<node>` | the parent of a location; also any list (`children`) below that location |
| `p<node>` | every node of the path (subtree tags) |
| `dq` | a search: anything can change what it finds |

An answer with more than 500 tags names `ez-all` only. A mutation names none. `parseCacheTags()` reads a header value
yourself (for example from a CDN log).

## Purging by event

Exponential writes every change to its event journal and sends it to webhooks and subscriptions. `tagsForEvent(event)`
turns an event into the tags to purge:

| Event | Tags |
|---|---|
| `publish`, `update`, `hide`, `reveal`, `trash`, `delete`, `mutation` | the server's `purgeTags` (Exponential 6.0.15 and later), and from the ids: `c<objectId>`, `l<nodeId>` for each node and the main node, `pl<parent>`, `l<parent>` and `p<parent>` for each parent, `p<node>` for every node of the paths when the event has them, and `dq` |
| `move` | as above, with both the old and the new parent |
| `clear` | `ez-all` |
| `ping` | none |
| an event of a package | `c<objectId>` when it names an object |

Why `l<parent>` too: the parent's page often lists its children, and its own answer was tagged `l<parent>`. Why
`p<...>`: a list deeper than the children (`children(depth: 4)`, `Tag.content`) is tagged with the ancestor it lists
below; the server's `purgeTags` name every ancestor of the content's paths. Why `dq`: a search may find the changed
content. Trash and delete events name the locations the object had (the kernel remembers them before removing them).

```ts
import { tagsForEvent } from '@exponentialcms/client';

const tags = tagsForEvent({ event: 'trash', objectId: 7, nodeIds: [107], parentNodeIds: [2], purgeTags: ['c7', 'l107', 'pl2', 'l2', 'p2', 'dq'] });
// ['c7', 'l107', 'pl2', 'l2', 'p2', 'dq']
```

## The webhook route

`createWebhookReceiver()` does the whole receiving side: verifies, drops duplicate deliveries, calls `invalidate`
with the tags. See [webhooks.md](webhooks.md) for every detail and framework.

**De-duplication is per process.** The receiver remembers the last 1000 delivery ids in memory. With several
instances behind a load balancer, a retried delivery may reach another instance and be processed twice. That is
harmless for purging (purging twice is idempotent); for anything else, de-duplicate in shared storage.

## Persisted queries and the server's response cache

Only persisted queries are kept in Exponential's response cache. An anonymous `GET` of one is answered in about 1 ms,
before the CMS even starts:

```ts
const result = await client.persisted<{ children: { nodes: { name: string }[] } }>('articles', { limit: 10 });
console.log(result.cacheState); // 'HIT', 'MISS' or 'BYPASS'
```

The server expires the whole response cache on every publish; you do not purge it. Details:
[persisted-queries.md](persisted-queries.md).

## CDN tag headers

When a CDN caches your **pages**, tag each page with the tags of every query it ran, so the webhook route can purge
the CDN by tag.

```ts
import { applyCacheTags } from '@exponentialcms/client';

const headers = new Headers({ 'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=60' });
const page = await client.execute('{ node(urlAlias: "news") { name } }');
const menu = await client.execute('{ children(parentId: 2) { nodes { name url } } }');
applyCacheTags(headers, page.cacheTags, { cdn: 'cloudflare' });
applyCacheTags(headers, menu.cacheTags, { cdn: 'cloudflare' });
// headers now has Cache-Tag: ez-all,c58,...
```

| Helper | Use it when |
|---|---|
| `cdnCacheTagHeaders(tags, cdn, prefix?)` | you build a headers object once, from all tags |
| `applyCacheTags(headers, tags, options)` | you add tags query by query to a `Headers` object; it refuses to tag private answers |
| `makePrivate(headers)` | a page shows a draft or signed-in content |

Rules the helpers enforce, which you should keep too:

1. **Never cut tags.** A CDN that reads a header in part misses purges. Too many tags (16 000 characters) throws
   `CacheTagOverflowError` (`cdnCacheTagHeaders`) or returns `overflow` and sets `no-store` (`applyCacheTags`).
2. **Never tag a private answer.** `private`, `no-store`, or a `Set-Cookie` header: no tag header and no CDN cache
   header.
3. **Set `Cache-Control` first.** `applyCacheTags` reads it.
4. **Prefix tags** when several sites share one CDN zone (`prefix: 'blog-'`), and use the same prefix in the
   webhook receiver (`tagPrefix`).

## Drafts and signed-in pages

A page that shows a preview (draft) or anything that depends on who is signed in must never reach a shared cache:

```ts
import { makePrivate, previewTokenFromRequest } from '@exponentialcms/client';

const headers = new Headers({ 'Cache-Control': 'public, s-maxage=600' });
if (previewTokenFromRequest(request)) makePrivate(headers); // private, no-store, Vary: Cookie, no tags
```

## Schema changes

`ClientResult.schemaHash` changes when a class, an attribute or the naming style changes. Cache it with your build:
when an answer's hash differs, your generated types and persisted queries may be stale. A purge does not help there;
a rebuild does.

## Checklist

- [ ] every cached entry is tagged with the `cacheTags` of every query it used
- [ ] a webhook end point with `--events=publish,update,move,hide,reveal,trash,delete,clear`
- [ ] the receiver's `tagPrefix` matches the prefix used when tagging
- [ ] search-driven pages tagged `dq` or short-lived
- [ ] previews and signed-in pages made private
- [ ] a fallback lifetime on everything (a missed webhook must not mean stale forever)
