# 02: The whole result

`execute()` returns more than the data: everything the headers of the answer said.

**Shows:** `ExponentialClient.execute()`, `ClientResult` (`cacheTags`, `schemaHash`, `requestId`, `cacheState`,
`rateLimit`, `status`, `errors`, `extensions`).

```bash
npm run build && npm run examples -- 02
```

| Field | From | Use it to |
|---|---|---|
| `cacheTags` | `X-Exponential-Cache-Tags` | tag your own cache, purge by event |
| `schemaHash` | `X-GraphQL-Schema` | regenerate types when it changes |
| `requestId` | `X-Request-Id` | quote it when you report a problem |
| `cacheState` | `X-GraphQL-Cache` | see whether the server's response cache answered (persisted queries) |
| `rateLimit` | `X-RateLimit-*` | slow down before you are refused |

A browser on another host sees these headers only when the site exposes them (CORS `ExposedHeaders[]`, see
[docs/exponential-background.md](../../docs/exponential-background.md)).
