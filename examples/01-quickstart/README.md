# 01: Quick start

Creates a client for a site, types a query with `gql`, and reads the data with `request()`.

**Shows:** `createClient()`, `gql`, `ExponentialClient.request()`, the `siteaccess` option.

```bash
npm run build && npm run examples -- 01
```

To ask a real site instead of the mock, drop the `fetch: site.fetch` option and set `url` to your site. The query is
the same; a real site answers with its own content.

What to look at:

- `gql<HomeData>` attaches the answer's type to the query text. The text is sent unchanged.
- `request()` returns `data` only and throws on any GraphQL error. Use `execute()` (example 02) for the headers.
- The client sends the query to `/api/graphql` of the URL you gave, with `X-Siteaccess: site`.
