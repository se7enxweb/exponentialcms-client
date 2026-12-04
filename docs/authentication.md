# Authentication

**What this is.** How a request signs in: anonymous, a personal API key, an OAuth token, or a strategy of your own;
which to use where; how refresh after a 401 works; and what the server checks. **When to use it.** Before you read
anything the role *Anonymous* may not read, and before any mutation.

Quick example:

```ts
import { anonymous, apiKey, bearerToken, createClient } from '@exponentialcms/client';

const visitor = createClient({ url: 'https://www.example.com', auth: anonymous() });
const build = createClient({ url: 'https://www.example.com', auth: apiKey(process.env['EXPONENTIAL_API_KEY'] ?? 'expk_missing') });
const member = createClient({ url: 'https://www.example.com', auth: bearerToken(() => session.accessToken, () => session.refresh()) });
```

## Which one where

| Where the code runs | Use | Why |
|---|---|---|
| a browser, public pages | `anonymous()` | nothing secret can live in a browser |
| a browser, signed-in visitor | `bearerToken()` with the visitor's OAuth token | the visitor's own policies |
| a browser that must exceed the anonymous rate limit | a **public read key** with `apiKey()` | read-only, limited to named siteaccesses, own rate limit |
| a server rendering public pages | `anonymous()` | the page shows what visitors may see; no surprises |
| a server, build step or CI reading drafts or restricted content | `apiKey()` with `graphql:read` | the key owner's policies |
| a server or script that writes content | `apiKey()` with `graphql:write` (and `graphql:read`) | each mutation checks the owner's policies |
| a code generator | `apiKey()` with `graphql:read` | introspection is for signed-in requests by default |

A server rendering pages for signed-in visitors should forward the visitor's token (`bearerToken`) rather than use
one powerful key: otherwise every visitor sees what the key owner sees.

## Anonymous

`anonymous()` sends no credentials. It is the default. The request runs as the anonymous user of the siteaccess and
reads what the role *Anonymous* allows. Anonymous requests are limited per IP address (`RateLimitAnonymous`, 120 per
minute by default); a server rendering many pages from one address can reach that limit, see
[performance.md](performance.md#rate-limits).

## Personal API keys

```ts
import { apiKey, createClient } from '@exponentialcms/client';

const client = createClient({
  url: 'https://www.example.com',
  auth: apiKey(process.env['EXPONENTIAL_API_KEY'] ?? 'expk_missing'),
});
```

- A key looks like `expk_<id>_<secret>`. `apiKey()` throws `TypeError` for anything that does not start with
  `expk_`, so a misconfigured environment fails at start-up, not at the first request.
- It is sent as `Authorization: Bearer <key>`. Exponential refuses keys in the address.
- Make one on the site: My account > API access, or `./console exp:graphql:enable --key-for=<login> --apply`, or
  `exp:graphql:keys --create`. The secret is shown **once**.
- Scopes: `graphql:read` for queries; `graphql:write` as well for mutations. The key's owner must still hold the
  policies (`content/read`, `content/edit` ...): a scope never grants more than the owner has.
- A key can be limited to siteaccesses (`--key-siteaccess`). A request in another siteaccess is refused.
- Revoking a key takes effect at once; cached rights of the server's response cache are forgotten too.

## Public read keys

The one kind of key a page may carry. Make it on the site:

```bash
./console exp:graphql:keys --create --public --scope=graphql:read --key-siteaccess=site
```

It has only `graphql:read`, works only in the siteaccesses it names, belongs to a user whose roles only read, and has
its own rate limit (`RateLimitPublicKey`, 3000 per minute) instead of sharing the visitors' per-address limit. Use it
with `apiKey()` like any key. Treat it as public: anybody can copy it from the page.

## OAuth tokens

```ts
import { bearerToken, createClient } from '@exponentialcms/client';

const client = createClient({
  url: 'https://www.example.com',
  auth: bearerToken(
    () => session.accessToken,          // read before every request
    async () => session.refresh(),       // once after a 401; true = retry
  ),
});
```

- `token` may be a string or a function (sync or async). A function is called before **every** request, so it can
  return a token your session refreshed in the meantime.
- An empty token sends no `Authorization` header: the request runs anonymously.
- Tokens come from the REST interface's OAuth flow of the site. Obtaining them (the authorization code flow, PKCE) is
  your application's or framework's job; the client only sends them.

## Refresh after a 401

When an answer has status `401` and the strategy has `onUnauthorized` (the `refresh` of `bearerToken`):

1. The client calls `onUnauthorized()` **once per request**.
2. If it returns `true`, the request is sent again with fresh headers. This retry does **not** use up a retry attempt.
3. If it returns `false`, or a second 401 follows, the error is thrown (`ExponentialGraphQLError` or
   `ExponentialHttpError` with `status` 401).

Subscriptions do the same when opening a stream. Make `refresh` safe to call concurrently: several requests may hit
a 401 at the same moment. A shared promise is the simplest guard:

```ts
let refreshing: Promise<boolean> | undefined;
async function refreshOnce(): Promise<boolean> {
  refreshing ??= session.refresh().finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}
```

## Your own strategy

`AuthStrategy` is two functions:

```ts
import { createClient, type AuthStrategy } from '@exponentialcms/client';

// a signed header your gateway checks, then forwards to Exponential with a key
const gateway: AuthStrategy = {
  headers: async () => ({ Authorization: `Bearer ${await mintGatewayToken()}` }),
};
declare function mintGatewayToken(): Promise<string>;
const client = createClient({ url: 'https://api.example.com', auth: gateway });
```

`headers()` may be sync or async and is called before every attempt. Its headers win over `options.headers`.

## Per-request credentials

One client per credential is the clean way. `client.with({ auth })` makes one cheaply:

```ts
import { bearerToken } from '@exponentialcms/client';

declare const visitorToken: string;
const asVisitor = client.with({ auth: bearerToken(visitorToken) });
```

Do not put an `Authorization` header in `RequestOptions.headers` for one request unless you must: it bypasses the
refresh logic.

## What the server checks

| Check | Failure |
|---|---|
| a credential is present but wrong or expired | `401`; never a silent fall-back to anonymous |
| a key without `graphql:read` | refused at `/api/graphql` |
| a mutation with a key without `graphql:write` | `FORBIDDEN` |
| an anonymous mutation (`AnonymousMutations=disabled`, the default) | `FORBIDDEN` |
| an anonymous subscription (`AnonymousSubscriptions=disabled`, the default) | `FORBIDDEN` |
| introspection without signing in (`Introspection=signed-in`, the default) | `INTROSPECTION_DISABLED` |
| a key limited to other siteaccesses | refused |

`{ currentUser { name signedInBy } }` tells you who a request runs as: `anonymous`, `apikey` or `token`.

## Never

- never put a personal API key in browser code, a mobile app bundle, or a public repository;
- never log `Authorization` headers (middleware sees them: redact them);
- never send credentials over plain `http:` outside local development.

More in [security.md](security.md).
