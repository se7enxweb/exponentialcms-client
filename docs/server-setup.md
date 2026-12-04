# What the site needs (server set-up checklist)

**What this is.** The checklist of server-side settings a site needs before `@exponentialcms/client` can do each
thing. **When to use it.** Setting up a new site, or handing requirements to the site's administrators.

Quick example, the one command that covers the first three items:

```bash
./console exp:graphql:enable --siteaccess=site --origin=https://www.example.com --key-for=frontend --apply
```

| # | For | Set on the server | Check |
|---|---|---|---|
| 1 | any request | the GraphQL API on in the siteaccess: `exp:graphql:enable --siteaccess=<name> --apply` (or Setup > GraphQL) | `exp:graphql:status --siteaccess=<name>` |
| 2 | a read-only public siteaccess | `MutationsEnabled=disabled` | a mutation answers `DISABLED` |
| 3 | browsers on another host | `rest.ini [CorsSettings]`: `Cors=enabled`, exact `AllowedOrigins[]`, and `ExposedHeaders[]` with `X-Exponential-Cache-Tags`, `X-GraphQL-Schema`, `X-GraphQL-Cache`, `X-Request-Id`, `ETag`, `X-RateLimit-*`, `Retry-After` | `result.cacheTags` is not empty in the browser |
| 4 | servers and build steps | a personal API key with `graphql:read` (`graphql:write` for mutations), made on the API access page of the user it runs as; never in a browser | `{ currentUser { signedInBy } }` answers `apikey` |
| 5 | Apache with PHP-FPM | `CGIPassAuth On`, or keys arrive as anonymous requests | as 4 |
| 6 | programs behind the request shield | exempt the API: `challenge-exempt /api/**` | no `ExponentialShieldChallengeError` |
| 7 | revalidation | a webhook end point: `exp:graphql:webhooks --add=front --url=... --events=publish,update,move,hide,reveal,trash,delete,clear --apply`; the signing secret into your front end's environment; the cronjob part `graphqlwebhooks` running | `exp:graphql:webhooks --test=front --apply` reaches your route |
| 8 | subscriptions | `Subscriptions=enabled` (default); a proxy that does not buffer `text/event-stream`; signed-in subscribers (or `AnonymousSubscriptions=enabled`) | `curl -N` on `/api/graphql/subscribe` shows `: subscribed` |
| 9 | persisted queries | `exp:graphql:persist <dir> --apply`; optionally `PersistedQueriesOnly=anonymous` | `GET /api/graphql?id=<name>` answers |
| 10 | code generation | introspection for the key (`Introspection=signed-in`, default) | `contentClasses` answers |
| 11 | previews | `createPreviewToken` allowed for editors; a stable secret key (`EXP_SECRET_KEY`) | `preview(token:)` answers the draft |
| 12 | uploads | `MaxUploadSize`, PHP's `upload_max_filesize` and `post_max_size` large enough | an upload of your largest file |

Clear the INI cache after every settings change: `php bin/php/ezcache.php --clear-tag=ini`.

The kernel documentation of all of it: `doc/eng-us/features/6.0/graphql.md` in the Exponential repository; the
essentials are in [exponential-background.md](exponential-background.md).
