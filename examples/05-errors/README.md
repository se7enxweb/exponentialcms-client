# 05: Errors

**Shows:** `ExponentialError` and its subclasses, `kind`, `status`, `requestId`, `ExponentialGraphQLError.codes` and
`hasCode()`, `ExponentialRateLimitError.retryAfterMs`, `ExponentialHttpError.body`, and `allowPartial`.

```bash
npm run build && npm run examples -- 05
```

The full table of errors, server codes and what to do about each is in
[docs/errors-and-retries.md](../../docs/errors-and-retries.md).

Decide by `kind` or `instanceof`, and by `codes` for GraphQL errors. Never parse `message`: it is translated
(`Accept-Language`) and may change wording between versions. The codes are a stable contract of the server.
