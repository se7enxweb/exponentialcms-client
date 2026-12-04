# Troubleshooting

**What this is.** Symptoms, their causes, and fixes, for everything that commonly goes wrong between
`@exponentialcms/client` and a site. **When to use it.** Something fails and the error alone does not tell you why.

Quick example, the first thing to run when anything is off: ask the site who you are and where.

```ts
const who = await client.execute<{ siteaccess: { name: string; languages: string[] }; currentUser: { name: string; signedInBy: string } }>(
  '{ siteaccess { name languages } currentUser { name signedInBy } }',
);
console.log(who.data, who.requestId, who.schemaHash);
```

## Connection and set-up

| Symptom | Cause | Fix |
|---|---|---|
| `ExponentialHttpError` 404, or `ExponentialGraphQLError` with `DISABLED` | the API is off in that siteaccess | `./console exp:graphql:enable --siteaccess=<name> --apply`; check `siteaccess` |
| `ExponentialInvalidResponseError` "not a GraphQL answer" | the URL does not reach Exponential's `/api/graphql` (a front end's catch-all route, a login page, a CDN rule) | `curl -i <url>/api/graphql`; fix routing |
| `ExponentialHttpError` 503 with `INTERNAL` | the GraphQL library is missing on the server | install `webonyx/graphql-php` on the server (`exp:graphql:status`) |
| `ExponentialNetworkError` | DNS, TLS, firewall, wrong host | `curl -v https://<host>/api/graphql`; on Node, a self-signed certificate needs `NODE_EXTRA_CA_CERTS` |
| `TypeError: No fetch` | a runtime without global `fetch` | pass `fetch` |
| `TypeError: createClient needs the url` | `url` empty (an unset environment variable) | check the environment |

## Credentials

| Symptom | Cause | Fix |
|---|---|---|
| `TypeError: An Exponential API key starts with expk_` | the variable holds something else (quotes, a token) | copy the key exactly as shown |
| `currentUser.signedInBy` is `anonymous` though you sent a key | the server never saw `Authorization` (a proxy strips it, or PHP-FPM without `CGIPassAuth`) | check the server: Apache needs `CGIPassAuth On` |
| 401 with a key | the key was revoked, or lacks `graphql:read`, or is limited to other siteaccesses | check the key page; `exp:graphql:keys` |
| `FORBIDDEN` on a mutation | no `graphql:write`, anonymous, or the owner's policies refuse it | add the scope; use a user who may |
| `INTROSPECTION_DISABLED` | reading the schema anonymously | sign in with a key |
| refresh loop | `refresh()` returns `true` but the new token is also refused | the client refreshes once per request; check your token source |

## Data

| Symptom | Cause | Fix |
|---|---|---|
| `node` is `null` | not readable by this user, hidden, wrong alias, other siteaccess | try with a key of an editor; check `urlAlias` without a leading `/`; check `siteaccess` |
| a list is shorter than expected | default page size 25; items the user may not read are left out | `limit` up to 100, cursors beyond |
| `VALIDATION`: cannot query field | the field name differs (naming style, `_field` suffix) or the class changed | look at the schema; regenerate types; compare `schemaHash` |
| a field is a `String` where you expected an object | the datatype has no GraphQL mapping (`mapped: false`) | read it as text; see the datatype table |
| wrong language | no translation in that language; the siteaccess's choice was used | read `language` in the answer |
| `COMPLEXITY_LIMIT` | nested lists multiply | smaller `limit` on inner lists, or split the query |

## Headers in the browser

| Symptom | Cause | Fix |
|---|---|---|
| `cacheTags` empty, `requestId` and `schemaHash` `undefined` in a browser | CORS does not expose the headers | `ExposedHeaders[]` in the siteaccess's `rest.ini` |
| a CORS error in the console | the origin is not in `AllowedOrigins[]`, or the preflight hits another siteaccess | add the exact origin; give the API host the CORS settings |

## Rate limits and the shield

| Symptom | Cause | Fix |
|---|---|---|
| `ExponentialRateLimitError` on a busy server | all anonymous requests share your server's IP budget | cache, persisted queries, a key, or a higher limit |
| `ExponentialRateLimitError` thrown at once | `Retry-After` longer than `maxDelayMs` | schedule a retry; raise `maxDelayMs` if waiting is fine |
| `ExponentialShieldChallengeError` | the request shield wants a browser check | exempt `/api/**` (`challenge-exempt`), or send a trusted key |

## Subscriptions

| Symptom | Cause | Fix |
|---|---|---|
| `FORBIDDEN` when subscribing | anonymous subscriptions are off | sign in |
| `SUBSCRIPTION_LIMIT` | too many open streams (5 per user, 10 per address) | share one stream |
| events stop after a few minutes and never resume | `reconnect: false`, or a proxy buffers the stream | keep `reconnect`; the proxy must not buffer `text/event-stream` |
| "The subscription stream ended at once, again and again" | the server closes the stream immediately (an error page, a misconfigured proxy) | open the URL with `curl -N` and look |

## Webhooks

| Symptom | Cause | Fix |
|---|---|---|
| always `bad_signature` | the body was parsed and re-serialized, or the wrong secret | verify `await request.text()` or the raw bytes; check the secret |
| always `stale_timestamp` | the receiver's clock is off | sync with NTP |
| `400` "no event (Payload=event is needed)" | the end point sends a persisted query's answer (`Payload=query`) | `Payload=event` for the receiver |
| deliveries pile up on the server | your route answers non-2xx or times out | `./console exp:graphql:webhooks --log` |
| events arrive twice | at-least-once delivery over several instances | de-duplicate in shared storage, or keep handlers idempotent |

## Getting help

Collect: the package version, the runtime and version, the `requestId` of the failing request, the error's `kind`,
`status` and `codes`, and the output of the "who am I" query above. The site's administrators find the request in the
server's logs by `requestId`.
