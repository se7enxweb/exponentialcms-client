# 14: Preview routes

**Shows:** `createPreviewHandler()`, `PreviewHandlerOptions`, `createPreviewExitHandler()`,
`previewTokenFromRequest()`, `readCookie()`, `PREVIEW_COOKIE`, `safeRedirectPath()`.

```bash
npm run build && npm run examples -- 14
```

The flow:

1. An editor asks the CMS for a preview token of a draft: the mutation `createPreviewToken(id, version, language,
   ttl)` (see `@exponentialcms/write`).
2. The editor opens `https://www.example.com/api/preview?token=<token>&to=/the/page`. The handler asks the site
   whether the token is valid (`preview(token:)`), stores it in an `HttpOnly`, `SameSite=Lax` cookie and redirects to
   the path, never to another host.
3. Pages read the token with `previewTokenFromRequest(request)`, query `preview(token:)` for the draft, and send the
   page with `makePrivate()` headers so no CDN keeps it.
4. `/api/preview/exit` drops the cookie.

| Status | Meaning |
|---|---|
| 307 | entered (or left) the preview |
| 400 | no token, or a malformed one |
| 401 | the site refused the token (expired, changed, or the secret key rotated) |
| 405 | not `GET` or `HEAD` |
| 503 | the site could not be asked (network, 5xx, rate limit) |

Behind a proxy that ends TLS, pass `secure: true`. See [docs/security.md](../../docs/security.md).
