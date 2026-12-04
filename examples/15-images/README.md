# 15: Images

**Shows:** `imageAttributes()`, `ImageValueLike`, `ImageAttributes`, `safeImageUrl()`.

```bash
npm run build && npm run examples -- 15
```

Ask for the aliases you need in the query, then build the attributes:

```graphql
{ node(urlAlias: "about") { ... on ng_article { image { alt variations(aliases: ["small", "medium", "large"]) { alias url width height } } } } }
```

- `src` is the alias you name; `srcset` holds the other aliases with a positive integer width and a safe URL.
- Only `http:`, `https:` and paths of the site pass. `javascript:`, `data:`, `//other-host` and anything with a
  hidden scheme do not.
- `width` and `height` are set only when the server sent positive integers.
- The result is attribute **values**. Let your framework escape them, or escape them yourself before writing HTML
  as a string.
