# Performance

**What this is.** What makes requests to Exponential fast or slow, how to measure it, and the settings on both sides
that matter. **When to use it.** Pages feel slow, a build takes long, you hit rate limits, or you plan capacity.

Quick example, the single biggest win: a persisted query sent as `GET` is answered from the server's response cache in
about a millisecond.

```ts
const result = await client.persisted('articles', { limit: 10 }); // GET /api/graphql?id=articles&variables=...
console.log(result.cacheState); // 'HIT' after the first request
```

## What a request costs on the server

Measured by the server's own benchmark (`exp:graphql:bench`) on a list of 50 articles with image, owner and address
(PHP-FPM 8.5 with OPcache, a shared host):

| Request | Median | p95 |
|---|---|---|
| cached persisted `GET` (anonymous) | 1.0 ms | 2.0 ms |
| `304 Not Modified` | 0.9 ms | 1.5 ms |
| cached persisted `POST` | 0.8 ms | 1.3 ms |
| cached, signed in with an API key | 0.8 to 1.0 ms | 1.5 to 2.2 ms |
| cached, through the kernel | 15 ms | 19 ms |
| not cached (an ad-hoc query) | 54 ms | 67 ms |

So: **persisted and cached** is about 50 times cheaper than ad-hoc. The server batches loading (50 articles with
their relations cost about 11 SQL statements), so one larger query is cheaper than many small ones.

## What the client costs

The client adds almost nothing: no dependencies, no parsing of your query (only a scan for `mutation` at the start),
one `JSON.stringify` of the body and one `JSON.parse` of the answer. Creating a client is cheap: it opens no
connection and holds no state beyond its options.

## Checklist, in order of effect

1. **Persist the queries of public pages** and call them with `persisted()`: answered from the response cache, also
   for API keys.
2. **Cache in your application or CDN** by `cacheTags`, purge by webhook ([caching.md](caching.md)). A page served
   from your cache costs the CMS nothing.
3. **One query per page**, not one per component: aliases and fragments let one request fetch the page, its menu and
   its footer. The server batches it.
4. **Ask only for what you show.** Every field costs; `totalCount` costs a count query, so leave it out when you do not
   show it.
5. **Small pages.** `limit`/`first` multiply the complexity of everything below them; 25 is the default, 100 the
   most.
6. **Image variations by alias**: ask `variations(aliases: [...])` for the sizes you use, not every alias.
7. **Run independent queries in parallel** with `Promise.all`; the client has no request queue.
8. **Keep connections warm.** Node's `fetch` reuses connections by default; on a server, reuse one client.

## Rate limits

| Caller | Limit (default) |
|---|---|
| anonymous, per IP address | 120 requests per 60 s |
| a signed-in user or a personal API key | 600 per 60 s |
| a public read key | 3000 per 60 s |

A server-rendered site that queries anonymously shares **one** anonymous budget for all its visitors (its own IP
address). Signs that you are near it: `result.rateLimit.remaining` falling, `ExponentialRateLimitError`. Remedies:
cache, persisted queries (cached answers still count, but are cheap), a key for the server, or ask the site to raise
`RateLimitAnonymous` for your address.

```ts
const result = await client.execute('{ siteaccess { name } }');
if ((result.rateLimit.remaining ?? Infinity) < 20) {
  console.warn('close to the rate limit; resets in', result.rateLimit.resetSeconds, 's');
}
```

## Timeouts and retries for throughput

The defaults favor correctness for pages: 30 s per attempt, 3 attempts. For a page that must answer quickly, lower
`timeoutMs` and serve a stale copy on failure; for a build, raise `retry.attempts`. A signal with
`AbortSignal.timeout(ms)` gives a hard deadline across retries.

## Subscriptions

Each open stream holds a PHP process on the server for up to 280 s. Open one stream per server process and fan the
events out yourself, rather than one per browser tab; or use webhooks for server-to-server.

## Measuring

- `middleware` with `onResponse` gives the duration and the cache state of every request ([middleware.md](middleware.md)).
- `X-GraphQL-Cache: HIT` (`result.cacheState`) tells you the server's cache answered.
- The server side: `./console exp:graphql:bench --url=... --id=<persisted query>`.

## Bundle size

The package is tree-shakable (`sideEffects: false`, ESM). A browser bundle that imports only `createClient` and
`gql` leaves out the webhook, preview, CDN and upload helpers.
