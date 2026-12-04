# 08: Persisted queries

**Shows:** `ExponentialClient.persisted()` by name, with variables, as `GET` (the default) and as `POST`.

```bash
npm run build && npm run examples -- 08
```

On the server, store the queries once (a dry run first, then `--apply`):

```bash
./console exp:graphql:persist frontend/queries/
./console exp:graphql:persist frontend/queries/ --apply
./console exp:graphql:persist --list
```

An anonymous `GET` of a persisted query is answered from the server's response cache before the CMS even starts
(`X-GraphQL-Cache: HIT`). With `PersistedQueriesOnly=anonymous`, anonymous visitors can run nothing else. See
[docs/caching.md](../../docs/caching.md) and [docs/performance.md](../../docs/performance.md).
