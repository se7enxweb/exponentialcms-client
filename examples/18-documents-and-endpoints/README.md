# 18: Documents, end points and request options

**Shows:** `endpointOf()`, `isMutationDocument()`, `TypedDocument`, and the request options `operationName`,
`method`, `mutation` and `headers`.

```bash
npm run build && npm run examples -- 18
```

- The client decides whether a document is a mutation from its **first operation** (comments, strings and leading
  fragments are skipped). A mutation is always `POST` and never retried unless `retryMutations` is set.
- `method: 'GET'` sends a query in the address. A proxy may cache it, and it ends up in access logs: keep secrets out.
- `mutation: true` forces mutation handling for a document the detector cannot judge.
