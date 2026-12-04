# Web helpers: previews, redirects, images, CDN headers, bodies (deep dive)

**What this is.** The framework-neutral helpers for routes and pages that get a Web `Request`: draft preview routes,
safe redirects, safe image attributes, CDN cache headers, and size-limited bodies. Every framework adapter of this SDK
is built on them. **When to use it.** Writing routes in React Router, SolidStart, Qwik City, Fresh, Hono, Workers,
Deno, or an adapter of your own.

Quick example:

```ts
import { createPreviewExitHandler, createPreviewHandler } from '@exponentialcms/client';

export const preview = createPreviewHandler({ client });        // GET /api/preview?token=...&to=/path
export const exitPreview = createPreviewExitHandler();           // GET /api/preview/exit?to=/path
```

## Preview routes

Editors want to see a draft as the front end renders it before publishing.

1. The editor (or an admin plugin) creates a token: the mutation `createPreviewToken(id, version, language, ttl)`
   (`@exponentialcms/write` has a typed call). Default lifetime 3600 s.
2. The editor opens `/api/preview?token=<token>&to=/the/page`.
3. `createPreviewHandler` asks the site `preview(token:)`; if valid, sets the cookie and redirects (307) to `to`.
4. Pages call `previewTokenFromRequest(request)`; with a token, they query `preview(token:)` and render the draft with
   private headers.
5. `/api/preview/exit` drops the cookie.

```ts
import { gql, makePrivate, previewTokenFromRequest } from '@exponentialcms/client';

const Draft = gql<{ preview: { name: string } | null }, { token: string }>`
  query Draft($token: String!) { preview(token: $token) { name } }
`;

export async function page(incoming: Request): Promise<Response> {
  const headers = new Headers({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, s-maxage=300' });
  const token = previewTokenFromRequest(incoming);
  if (token) {
    makePrivate(headers);
    const { preview } = await client.request(Draft, { token });
    return new Response(`<h1>${preview?.name ?? 'Expired preview'}</h1>`, { headers });
  }
  return new Response('<h1>Published page</h1>', { headers });
}
```

Answers of `createPreviewHandler`:

| Status | When | Body |
|---|---|---|
| 307 | the token is valid | none; `Location` and `Set-Cookie` |
| 400 | no token, or not well-formed (letters, digits, `_ . -`, up to 4096 characters) | text |
| 401 | the site refused the token (`preview` is `null` or a GraphQL error) | text |
| 405 | not `GET` or `HEAD` | text |
| 503 | the site could not be asked (network, 5xx, rate limit, timeout) | text |

Every answer is `Cache-Control: no-store`. The cookie: `<name>=<token>; Path=<path>; HttpOnly; SameSite=Lax;
Max-Age=<maxAgeSeconds>` and `Secure` on `https:` (or when `secure: true`).

Hardening:

- **Behind a TLS-terminating proxy** your route sees `http:`: set `secure: true`.
- **Shared parent domains**: name the cookie `__Host-exp_preview` in both handlers and in `previewTokenFromRequest`;
  browsers then accept it only from your exact host.
- The preview check needs no credentials: a token is its own permission. Use an anonymous client for it.

## Safe redirects

`safeRedirectPath(to)` returns `to` only when it is a path of this site, else `/`:

| Input | Result | Why |
|---|---|---|
| `/news?page=2#top` | `/news?page=2#top` | a path |
| `https://evil.example/` | `/` | another host |
| `//evil.example` | `/` | protocol-relative: another host |
| `/\evil.example` | `/` | browsers read `\` as `/` |
| `/..//evil.example` | `/` | resolves to `//evil.example` |
| `/%0d%0aSet-Cookie:x` | kept, percent-encoded | encoded characters cannot split headers |
| `news` | `/` | not absolute |

Use it for every redirect target that comes from a request.

## Images

`imageAttributes(image, alias, options)` builds `<img>` attributes from an `Image` value:

```ts
import { imageAttributes, type ImageValueLike } from '@exponentialcms/client';

declare const image: ImageValueLike; // image { alt variations(aliases: ["small", "medium", "large"]) { alias url width height } }
const attrs = imageAttributes(image, 'medium', { srcSetAliases: ['small', 'medium', 'large'], sizes: '(min-width: 800px) 50vw, 100vw' });
```

- `src` comes from the named alias; `null` when that alias is missing or unsafe.
- `srcset` lists the other aliases that have a safe URL without spaces or commas and a positive integer width.
- `width`/`height` only when positive integers; `sizes` only with a `srcset`.
- `alt`: the image's own, else `options.alt`, else `''` (decorative).

`safeImageUrl(url)` alone: `http(s):` and site paths pass; `javascript:`, `data:`, `vbscript:`, `//host`, and schemes
hidden by whitespace or control characters do not. It returns a URL: escape it as an attribute.

## CDN headers

See [caching.md](caching.md#cdn-tag-headers). In short: `cdnCacheTagHeaders()` for one header object,
`applyCacheTags()` to merge per query into a `Headers` object safely, `makePrivate()` for private pages,
`isPrivateCacheControl()`, `CDN_CACHE_CONTROL_HEADERS` and `CDN_TAG_HEADERS` for adapters of your own.

## Bodies with a limit

`readBodyLimited(request, limitBytes)` returns the body bytes, refusing a declared `Content-Length` over the limit
before reading, and cancelling a stream as soon as it passes the limit (`BodyTooLargeError`, answer 413). Use it for
any body a stranger sends.

## Cookies

`readCookie(header, name)` returns one cookie's raw value (not URL-decoded) from a `Cookie` header, or `undefined`.
