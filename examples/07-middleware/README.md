# 07: Middleware

**Shows:** the `middleware` option and the `Middleware`, `RequestContext` and `ResponseContext` types: `onRequest`
(may change the headers), `onResponse` (status, headers, duration) and `onError` (every failure, before any retry).

```bash
npm run build && npm run examples -- 07
```

- Middleware runs in the order you list it, for **every attempt**: a request retried twice calls `onRequest` three
  times (see `context.attempt`).
- `onRequest` may change `context.headers`: that is the documented use. The client sends what the context holds after
  the hooks, so a change of `url`, `method` or `body` takes effect too, but it is not part of the documented contract
  and may change in a major version. Prefer the client's options for those.
- `onError` sees the error before the client decides whether to retry it.
- A hook that throws makes the request fail with that error. Keep hooks small and catch inside them.
