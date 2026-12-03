# What the site needs

1. **The GraphQL API on** in the siteaccess: `./console exp:graphql:enable --siteaccess=<name> --apply` (Setup >
   GraphQL). A read-only public siteaccess: `MutationsEnabled=disabled`.
2. **For browsers on another host: CORS** in that siteaccess's `rest.ini`: `[CorsSettings] Cors=enabled`,
   `AllowedOrigins[]` with the exact origins, and `ExposedHeaders[]` with `X-Exponential-Cache-Tags`,
   `X-GraphQL-Schema`, `X-Request-Id`, `ETag`, `X-RateLimit-Remaining` and `Retry-After`, or a script cannot read them.
3. **Keys for servers and build steps**: a personal API key with `graphql:read` (and `graphql:write` for mutations),
   made on the API access page of the user it runs as. Never in a browser.
4. **The request shield**: exempt the API path from the browser check for programs (`challenge-exempt /api/**`), or
   the client reports `ExponentialShieldChallengeError`.
5. **Webhooks for revalidation**: `exp:graphql:webhooks --add=...`, the signing secret into your front end's
   environment.

The kernel documentation of all of it: `doc/eng-us/features/6.0/graphql.md` ("Browser clients: CORS and keys per
siteaccess", "Speed", "Real time: webhooks and subscriptions").
