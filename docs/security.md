# Security

**What this is.** The security model of `@exponentialcms/client` and of the server it talks to, what the package does
for you, and what remains your job. **When to use it.** Before going to production, and in every code review of code
that handles keys, webhooks, previews, redirects or HTML.

Quick example, the three rules that matter most:

```ts
import { apiKey, createClient, verifyWebhook } from '@exponentialcms/client';

// 1. keys only on servers, from the environment, never in a bundle
const server = createClient({ url: 'https://cms.example.com', auth: apiKey(process.env['EXPONENTIAL_API_KEY'] ?? 'expk_missing') });

// 2. verify every webhook over the raw body before acting on it
const body = await request.text();
const check = await verifyWebhook({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? '',
  timestamp: request.headers.get('X-Exponential-Timestamp'),
  signature: request.headers.get('X-Exponential-Signature'),
  body,
});

// 3. never interpolate user input into query text: use variables
await server.request('query Q($alias: String) { node(urlAlias: $alias) { name } }', { alias: new URL(request.url).pathname });
```

## The model

- **The server decides.** Every request runs as a user, and the server applies that user's policies to every object,
  field and relation. The client cannot widen what a user may read or change. A front end's security therefore rests
  on *which credentials it sends*.
- **Anonymous by default.** A client without `auth` reads what the role *Anonymous* may read.
- **Credentials in one header.** Keys and tokens go in `Authorization` only. The server refuses keys in the address.

## What the package does for you

| Risk | What the package does |
|---|---|
| a key in an address or a log line of a proxy | sends credentials only in `Authorization` |
| a malformed key slipping into production | `apiKey()` throws at start-up unless it starts with `expk_` |
| a mutation sent twice after a timeout | never retries mutations unless you ask |
| forged or replayed webhooks | `verifyWebhook` checks HMAC-SHA-256 in constant time and a 300 s timestamp window |
| a webhook body that is huge | the receiver reads at most `maxBodyBytes` (1 MiB), declared or streamed, and answers 413 |
| a body re-encoded before verification | the receiver verifies over the exact bytes received |
| open redirects in preview routes | `safeRedirectPath` allows only paths of the same site (dot segments, backslashes, control characters refused) |
| a preview token leaking to scripts | the preview cookie is `HttpOnly`, `SameSite=Lax`, `Secure` on https, `Cache-Control: no-store` |
| `javascript:` or `data:` image addresses | `safeImageUrl` and `imageAttributes` pass only `http(s):` and site paths |
| drafts in a CDN | `makePrivate` and `applyCacheTags` never tag or publicly cache a private answer or one that sets a cookie |
| a CDN purge missing a page | tags are never cut; an overflow switches caching off for that answer |
| header injection through tags | only tags of letters, digits, `_ . -` are written to CDN headers |

## What remains your job

### Keys

- Personal API keys only on servers, in build steps, in CI secrets. Never in browser code, mobile bundles,
  `NEXT_PUBLIC_*` / `VITE_*` variables, or a repository.
- Give each front end its own key, with the smallest scope (`graphql:read` unless it writes) and limited to its
  siteaccesses. The key's **owner** should have only the policies the front end needs.
- Rotate a key by making a new one, deploying it, then revoking the old one.
- A browser that needs a key uses a **public read key**.

### Query text

Never build query text from user input. Use variables: they are typed and validated by the server.

```ts
// wrong: an alias with a quote breaks out of the string
// client.request(`{ node(urlAlias: "${alias}") { name } }`)

// right
declare const alias: string;
await client.request('query Q($alias: String) { node(urlAlias: $alias) { name } }', { alias });
```

`gql` interpolation is for composing your own fragments, never for values.

### HTML from the server

Rich text (`html` of a `RichText` field) is produced by the server from the editors' content. Treat it like any HTML
that editors control: render it as HTML only if you trust your editors, and sanitize it otherwise.
`@exponentialcms/richtext` renders rich text with an allow-list. Escape every other string (names, titles) before
writing it into HTML: the client returns data, never escaped markup.

### Webhooks

- Verify **before** doing anything, over the **raw** body (`await request.text()` or the bytes; never
  `JSON.stringify(await request.json())`).
- Keep the secret in a secret store; it is shown once by the server.
- Answer 2xx only after you handled the event: a failure must make the server retry.
- De-duplicate by `X-Exponential-Delivery`.
- Keep `toleranceSeconds` small (300): it is the replay window.

### Previews

- Drafts must never reach a shared cache: `makePrivate(headers)` on every page rendered with a preview token.
- On a domain whose subdomains you do not control, name the cookie `__Host-exp_preview` (in both handlers and in
  `previewTokenFromRequest`), so a sibling subdomain cannot plant one.
- Behind a TLS-terminating proxy set `secure: true`.

### Middleware and logging

Middleware sees every header, `Authorization` included. Redact before logging. Do not log variables of mutations
wholesale: they hold editors' content and possibly personal data.

### Transport

Use `https:` for every non-local site. The client does not refuse `http:`, so a misconfigured URL would send keys in
clear text.

## Reporting a vulnerability

Report security problems privately to the maintainers (see the repository's security policy on GitHub, or
info@se7enx.com), not in a public issue. Include the package version and, for server-side findings, the `requestId`.
