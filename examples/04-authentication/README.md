# 04: Authentication

**Shows:** `anonymous()`, `apiKey()`, `bearerToken()` with a refresh callback, and a custom `AuthStrategy`.

```bash
npm run build && npm run examples -- 04
```

| Strategy | Who it runs as | Where it may run |
|---|---|---|
| `anonymous()` (default) | the role Anonymous of the siteaccess | anywhere, browsers included |
| `apiKey('expk_...')` | the owner of the key, scope `graphql:read` (`graphql:write` for mutations) | servers, build steps, CI; **never a browser** |
| `bearerToken(token, refresh?)` | the user the OAuth token was issued to | servers and browsers (a visitor's own token) |
| your own `AuthStrategy` | whatever headers you return | anywhere |

On a `401`, the client calls `onUnauthorized` (the `refresh` of `bearerToken`) **once**. If it returns `true`, the
request is sent again with fresh headers, and that retry does not count as a retry attempt. See
[docs/authentication.md](../../docs/authentication.md).
