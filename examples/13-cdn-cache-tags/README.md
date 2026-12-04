# 13: CDN cache tags

**Shows:** `parseCacheTags()`, `CACHE_TAG_HEADER`, `cdnCacheTagHeaders()`, `CdnName`, `CacheTagOverflowError`,
`applyCacheTags()`, `ApplyCacheTagsOptions`, `makePrivate()`, `isPrivateCacheControl()`,
`CDN_CACHE_CONTROL_HEADERS`, `CDN_TAG_HEADERS`.

```bash
npm run build && npm run examples -- 13
```

| `cdn` | Header | Separator | Longest tag |
|---|---|---|---|
| `cloudflare` | `Cache-Tag` | `,` | 1024 |
| `fastly` | `Surrogate-Key` | space | 1024 |
| `netlify` | `Netlify-Cache-Tag` | `,` | 1024 |
| `akamai` | `Edge-Cache-Tag` | `,` | 128 |
| `exponential` (default) | `X-Exponential-Cache-Tags` | space | 1024 |

The whole header may hold 16 000 characters for every CDN. Tags are never cut, because a header the CDN reads only in
part means a purge that misses the page. Set `Cache-Control` **before** `applyCacheTags()`: it reads it to decide
whether the answer may be tagged at all. See [docs/caching.md](../../docs/caching.md).
