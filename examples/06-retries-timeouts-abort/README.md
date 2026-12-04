# 06: Retries, timeouts and cancelling

**Shows:** the `retry` and `timeoutMs` options, `RetryOptions`, the `signal` request option, `parseRetryAfter()` and
`backoffDelay()`, and that mutations are never sent twice by default.

```bash
npm run build && npm run examples -- 06
```

| Failure | Retried? |
|---|---|
| network error, timeout, HTTP 502, 503, 504 | yes, with exponential backoff and full jitter |
| HTTP 429 with `Retry-After` up to `maxDelayMs` | yes, after exactly `Retry-After` |
| HTTP 429 with a longer `Retry-After` | no: thrown at once, so you can schedule it yourself |
| a GraphQL error, another HTTP status, the shield's browser check | no |
| any failure of a **mutation** | no, unless `retryMutations: true` |

See [docs/errors-and-retries.md](../../docs/errors-and-retries.md).
