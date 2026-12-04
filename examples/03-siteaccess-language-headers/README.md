# 03: Siteaccesses, languages and headers

**Shows:** the options `siteaccess`, `acceptLanguage` and `headers`, `ExponentialClient.with()`, `endpoint`, and the
`language` argument of a query.

```bash
npm run build && npm run examples -- 03
```

- `siteaccess` goes out as `X-Siteaccess`. Without it, the siteaccess of the host answers.
- `acceptLanguage` goes out as `Accept-Language`. It chooses the language of **error messages** only. Content
  languages are the `language` argument of `node`, `content`, `children` and `search`.
- `with()` returns a new client with some options replaced. The original client does not change.
