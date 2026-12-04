# 16: Reading a body with a limit

**Shows:** `readBodyLimited()` and `BodyTooLargeError`.

```bash
npm run build && npm run examples -- 16
```

The webhook receiver uses it (`maxBodyBytes`, 1 MiB by default). Use it in any route that reads a body sent by a
stranger: a declared `Content-Length` over the limit is refused before reading, and a chunked body, or one whose
`Content-Length` lies, is cancelled as soon as it passes the limit. Answer `413` on `BodyTooLargeError`.
