/**
 * Helpers for the web routes and pages of any framework that hands a route a Web Request (React Router, SolidStart,
 * Qwik City, Fresh, Hono, Cloudflare Workers, Deno Deploy ...): the draft preview route, safe redirects and image
 * addresses, and the cache-tag headers of the common CDNs.
 *
 *   // a preview route: /api/preview?token=<preview token>&to=/path
 *   export const GET = createPreviewHandler({ client });
 *   // a page: the draft while the cookie is there
 *   const token = previewTokenFromRequest(request);
 */

import type { ExponentialClient } from './client.js';
import { ExponentialGraphQLError } from './errors.js';

export const PREVIEW_COOKIE = 'exp_preview';

const TOKEN = /^[\w.-]{1,4096}$/;

/**
 * A path on this site to go to: absolute paths only, never another host. Control characters and backslashes are
 * refused (browsers drop the one and read the other as a slash, which turns /\t/evil.com into another host), and dot
 * segments are resolved first (/..//evil.com is //evil.com).
 */
export function safeRedirectPath(to: string | null | undefined): string {
  // eslint-disable-next-line no-control-regex -- control characters are what is refused here
  if (!to || !to.startsWith('/') || /[\u0000-\u001f\u007f\\]/.test(to)) {
    return '/';
  }
  const base = 'https://same.invalid';
  let url: URL;
  try {
    url = new URL(to, base);
  } catch {
    return '/';
  }
  if (url.origin !== base) {
    return '/';
  }
  const out = url.pathname + url.search + url.hash;
  return out.startsWith('//') || out.startsWith('/\\') ? '/' : out;
}

/**
 * An image address that is safe in src: http(s) or a path on the site; anything else (javascript:, data:) is not.
 * The result is a URL, not HTML: set it as an attribute through your framework (which escapes it), or escape it
 * yourself before you paste it into an HTML string.
 */
export function safeImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  // eslint-disable-next-line no-control-regex -- control characters hide a scheme from naive checks
  const probe = trimmed.replace(/[\u0000- \u007f]+/g, '').toLowerCase();
  if (/^https?:\/\//.test(probe)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/.test(probe) || probe.replace(/\\/g, '/').startsWith('//')) return null;
  return trimmed;
}

/** The fields of an Image (GraphQL) the image helpers read: ask for variations(aliases: [...]) and alt. */
export interface ImageValueLike {
  alt?: string | null;
  variations?: { alias: string; url: string | null; width: number | null; height: number | null }[] | null;
}

export interface ImageAttributes {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  srcset?: string;
  sizes?: string;
}

/**
 * The attributes of an <img> of an image alias, with a srcset of other aliases by width; null when the alias was not
 * asked for or its address is not safe. Every framework's image component of this SDK is built on it.
 */
export function imageAttributes(
  image: ImageValueLike | null | undefined,
  alias: string,
  options: { srcSetAliases?: string[]; sizes?: string; alt?: string } = {},
): ImageAttributes | null {
  const variations = image?.variations ?? [];
  const main = variations.find((v) => v.alias === alias);
  const src = safeImageUrl(main?.url);
  if (!main || src === null) {
    return null;
  }
  const srcset = (options.srcSetAliases ?? [])
    .map((name) => variations.find((v) => v.alias === name))
    .filter((v): v is { alias: string; url: string; width: number; height: number | null } =>
      Boolean(
        v?.url &&
          typeof v.width === 'number' &&
          Number.isInteger(v.width) &&
          v.width > 0 &&
          safeImageUrl(v.url) !== null &&
          // eslint-disable-next-line no-control-regex -- a srcset entry is a URL without spaces, commas or controls
          !/[\s,\u0000-\u001f\u007f]/.test(v.url.trim()),
      ),
    )
    .map((v) => `${v.url.trim()} ${v.width}w`)
    .join(', ');
  // options.alt is the fallback for an image without alternative text (an empty alt counts as none)
  const out: ImageAttributes = { src, alt: image?.alt || options.alt || '' };
  // sizes go into HTML attributes: positive integers only, whatever the server sent
  if (Number.isInteger(main.width) && (main.width as number) > 0) out.width = main.width as number;
  if (Number.isInteger(main.height) && (main.height as number) > 0) out.height = main.height as number;
  if (srcset) {
    out.srcset = srcset;
    if (options.sizes) out.sizes = options.sizes;
  }
  return out;
}

/** A cookie of a Cookie header, or undefined. */
export function readCookie(header: string | null | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) {
      return part.slice(eq + 1).trim();
    }
  }
  return undefined;
}

/** The preview token of a request's cookie, or undefined; only a well-formed token is returned. */
export function previewTokenFromRequest(request: { headers: Headers }, cookieName = PREVIEW_COOKIE): string | undefined {
  const token = readCookie(request.headers.get('Cookie'), cookieName);
  return token && TOKEN.test(token) ? token : undefined;
}

export interface PreviewHandlerOptions {
  /** Checks the token: a client of the site (a preview needs no sign-in). */
  client: Pick<ExponentialClient, 'request'>;
  /** Seconds the cookie lives (default 600; the token's own expiry still applies). */
  maxAgeSeconds?: number;
  /** The cookie name (default exp_preview). */
  cookieName?: string;
  /** The Secure flag of the cookie (default: when the request is https; set true behind a proxy that ends TLS). */
  secure?: boolean;
  /** The cookie's Path (default /). */
  path?: string;
}

/**
 * The GET handler of a preview route: checks the token with the site, keeps it in an HttpOnly cookie and redirects to
 * the page (only a path of this site). The token comes from the mutation createPreviewToken (@exponentialcms/write).
 * Every answer is Cache-Control: no-store.
 */
export function createPreviewHandler(options: PreviewHandlerOptions): (request: Request) => Promise<Response> {
  const cookie = options.cookieName ?? PREVIEW_COOKIE;
  if (!/^[\w-]+$/.test(cookie)) {
    throw new TypeError('the cookie name may hold letters, digits, _ and - only');
  }
  const path = options.path ?? '/';
  if (!/^\/[\w./-]*$/.test(path)) {
    throw new TypeError('the cookie path is an absolute path of letters, digits, _ . / and -');
  }
  const refuse = (text: string, status: number) =>
    new Response(text, { status, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' } });
  const seconds = options.maxAgeSeconds ?? 600;
  if (!Number.isFinite(seconds)) {
    throw new TypeError('maxAgeSeconds is a finite number of seconds');
  }
  const maxAge = Math.max(1, Math.floor(seconds));
  return async (request) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return refuse('GET only', 405);
    }
    const url = new URL(request.url);
    const token = url.searchParams.get('token');
    if (!token || !TOKEN.test(token)) {
      return refuse('a preview token is needed', 400);
    }
    try {
      const data = await options.client.request<{ preview: { id: number } | null }>(
        'query ExponentialPreviewCheck($token: String!) { preview(token: $token) { id } }',
        { token },
      );
      if (!data.preview) {
        return refuse('the preview token is not valid', 401);
      }
    } catch (error) {
      // the site refused the token (a GraphQL error) or could not be asked (network, 5xx, rate limit, timeout)
      return error instanceof ExponentialGraphQLError
        ? refuse('the preview token is not valid or has expired', 401)
        : refuse('the site could not check the preview token, try again', 503);
    }
    const secure = (options.secure ?? url.protocol === 'https:') ? '; Secure' : '';
    return new Response(null, {
      status: 307,
      headers: {
        Location: safeRedirectPath(url.searchParams.get('to')),
        'Set-Cookie': `${cookie}=${token}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`,
        'Cache-Control': 'no-store',
      },
    });
  };
}

/** The GET handler that ends a preview: drops the cookie and redirects (only a path of this site). */
export function createPreviewExitHandler(options: { cookieName?: string; path?: string } = {}): (request: Request) => Response {
  const cookie = options.cookieName ?? PREVIEW_COOKIE;
  if (!/^[\w-]+$/.test(cookie)) {
    throw new TypeError('the cookie name may hold letters, digits, _ and - only');
  }
  const path = options.path ?? '/';
  if (!/^\/[\w./-]*$/.test(path)) {
    throw new TypeError('the cookie path is an absolute path of letters, digits, _ . / and -');
  }
  return (request) =>
    new Response(null, {
      status: 307,
      headers: {
        Location: safeRedirectPath(new URL(request.url).searchParams.get('to')),
        'Set-Cookie': `${cookie}=; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=0`,
        'Cache-Control': 'no-store',
      },
    });
}

/** The CDNs whose tag header is known: Cloudflare Cache-Tag, Fastly Surrogate-Key, Netlify-Cache-Tag, Akamai Edge-Cache-Tag. */
export type CdnName = 'cloudflare' | 'fastly' | 'netlify' | 'akamai' | 'exponential';

/**
 * Header name, separator and limits. The limits are deliberately below the vendors' documented ones (Cloudflare and
 * Fastly read at most 16 KB of tags, Akamai 128 characters per tag), so a header this function writes is read whole.
 */
const CDN_HEADERS: Record<CdnName, { name: string; separator: string; maxTag: number; maxHeader: number }> = {
  cloudflare: { name: 'Cache-Tag', separator: ',', maxTag: 1024, maxHeader: 16_000 },
  fastly: { name: 'Surrogate-Key', separator: ' ', maxTag: 1024, maxHeader: 16_000 },
  netlify: { name: 'Netlify-Cache-Tag', separator: ',', maxTag: 1024, maxHeader: 16_000 },
  akamai: { name: 'Edge-Cache-Tag', separator: ',', maxTag: 128, maxHeader: 16_000 },
  exponential: { name: 'X-Exponential-Cache-Tags', separator: ' ', maxTag: 1024, maxHeader: 16_000 },
};

const CDN_TAG = /^[A-Za-z0-9_.-]+$/;

/** A page shows more tags than one CDN header can carry: cache it for a short time only, or not at all. */
export class CacheTagOverflowError extends RangeError {
  constructor(
    readonly cdn: CdnName,
    readonly length: number,
  ) {
    super(`${length} characters of cache tags do not fit into one ${CDN_HEADERS[cdn].name} header`);
    this.name = 'CacheTagOverflowError';
  }
}

/**
 * The header that tags a page in a CDN, from the cache tags of the answers it shows (ClientResult.cacheTags), each
 * with an optional prefix (several sites in one CDN zone; letters, digits, _ . and - only). Tags that are not plain
 * names are left out; an empty list gives no header.
 *
 * Tags are never cut: a header the CDN would read only in part means a purge that misses the page. When the tags do
 * not fit, it throws CacheTagOverflowError; catch it and send the page with a short max-age (or no-store) instead.
 */
export function cdnCacheTagHeaders(tags: Iterable<string>, cdn: CdnName = 'exponential', prefix = ''): Record<string, string> {
  const spec = CDN_HEADERS[cdn];
  if (prefix !== '' && !CDN_TAG.test(prefix)) {
    throw new TypeError('a tag prefix holds letters, digits, _ . and - only');
  }
  const out = [...new Set([...tags].map((t) => prefix + t))].filter((t) => CDN_TAG.test(t) && t.length <= spec.maxTag);
  if (out.length === 0) {
    return {};
  }
  const value = out.join(spec.separator);
  if (value.length > spec.maxHeader) {
    throw new CacheTagOverflowError(cdn, value.length);
  }
  return { [spec.name]: value };
}

/** A request body larger than the limit (answer 413). */
export class BodyTooLargeError extends RangeError {
  constructor(readonly limitBytes: number) {
    super(`the body is larger than ${limitBytes} bytes`);
    this.name = 'BodyTooLargeError';
  }
}

/**
 * The body of a Web Request as bytes, at most limitBytes (a positive integer; default 1 MB): a larger declared
 * Content-Length is refused before reading, and a stream (chunked, or a Content-Length that lies) is cut off as soon
 * as it passes the limit. Throws BodyTooLargeError.
 */
export async function readBodyLimited(request: Request, limitBytes = 1_048_576): Promise<Uint8Array> {
  if (!Number.isInteger(limitBytes) || limitBytes < 1) {
    throw new TypeError('limitBytes is a positive integer');
  }
  const raw = request.headers.get('Content-Length');
  const declared = raw !== null && /^\s*\d+\s*$/.test(raw) ? Number(raw) : Number.NaN;
  if (Number.isFinite(declared) && declared > limitBytes) {
    throw new BodyTooLargeError(limitBytes);
  }
  if (!request.body) {
    return new Uint8Array(0);
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limitBytes) {
      await reader.cancel().catch(() => undefined);
      throw new BodyTooLargeError(limitBytes);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Headers by which a CDN decides on its own whether to keep an answer, whatever Cache-Control says: a private answer
 * must carry none of them.
 */
export const CDN_CACHE_CONTROL_HEADERS: readonly string[] = [
  'CDN-Cache-Control',
  'Cloudflare-CDN-Cache-Control',
  'Vercel-CDN-Cache-Control',
  'Netlify-CDN-Cache-Control',
  'Surrogate-Control',
  'Edge-Control',
  'X-Accel-Expires',
];

/** The tag headers of every CDN cdnCacheTagHeaders() writes. */
export const CDN_TAG_HEADERS: readonly string[] = Object.values(CDN_HEADERS).map((h) => h.name);

/** Cache-Control says the answer is for one visitor or for nobody (private, no-store). */
export function isPrivateCacheControl(value: string | null | undefined): boolean {
  return !!value && /(^|[\s,])(private|no-store)([\s,=]|$)/i.test(value);
}

function addVary(headers: Headers, name: string): void {
  const current = headers.get('Vary');
  if (current === '*') return;
  const names = (current ?? '').split(',').map((n) => n.trim()).filter(Boolean);
  if (!names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
  headers.set('Vary', names.join(', '));
}

/**
 * Makes an answer private (a preview, a signed-in page): Cache-Control: private, no-store, no CDN cache header and no
 * tag header, and Vary: Cookie (the answer depends on the cookie).
 */
export function makePrivate(headers: Headers): void {
  headers.set('Cache-Control', 'private, no-store');
  for (const name of [...CDN_CACHE_CONTROL_HEADERS, ...CDN_TAG_HEADERS]) headers.delete(name);
  addVary(headers, 'Cookie');
}

export interface ApplyCacheTagsOptions {
  cdn?: CdnName;
  /** Prefix of every tag (several sites in one CDN zone). */
  prefix?: string;
  /** The status of the answer: only 2xx answers are tagged (default 200). */
  status?: number;
  /** Cache-Control when the tags do not fit one header (default no-store: nothing caches what cannot be purged). */
  overflowCacheControl?: string;
}

/** Headers objects whose tags did not fit: they stay untagged for the rest of the answer (no marker header). */
const overflowed = new WeakMap<Headers, string>();

function enforceOverflow(headers: Headers, cacheControl: string): void {
  for (const name of [...CDN_CACHE_CONTROL_HEADERS, ...CDN_TAG_HEADERS]) headers.delete(name);
  headers.set('Cache-Control', cacheControl);
}

/**
 * Tags an answer for the CDN, merging with the tags it already carries (call it once per query of a page, and set
 * Cache-Control before, never after). It never makes an answer more public than it is:
 * - an answer whose tags overflowed before stays untagged, with its overflow Cache-Control: `overflow`;
 * - a private answer (Cache-Control private or no-store) loses every tag and CDN cache header; one that sets a
 *   cookie is made private (makePrivate): `private`;
 * - an answer that is not 2xx is left alone: `skipped`;
 * - tags that do not fit one header remove the tag header and every CDN cache header, and set overflowCacheControl
 *   (default no-store): `overflow`.
 */
export function applyCacheTags(headers: Headers, tags: Iterable<string>, options: ApplyCacheTagsOptions = {}): 'tagged' | 'private' | 'skipped' | 'overflow' {
  if (options.prefix && !CDN_TAG.test(options.prefix)) {
    throw new TypeError('a tag prefix holds letters, digits, _ . and - only');
  }
  const cdn = options.cdn ?? 'exponential';
  const spec = CDN_HEADERS[cdn];
  const status = options.status ?? 200;
  const earlier = overflowed.get(headers);
  if (earlier !== undefined) {
    enforceOverflow(headers, earlier);
    return 'overflow';
  }
  if (headers.has('Set-Cookie')) {
    makePrivate(headers);
    return 'private';
  }
  if (isPrivateCacheControl(headers.get('Cache-Control'))) {
    for (const name of [...CDN_CACHE_CONTROL_HEADERS, ...CDN_TAG_HEADERS]) headers.delete(name);
    return 'private';
  }
  if (status < 200 || status > 299) return 'skipped';
  // Headers.get() joins repeated values with ", ": split on spaces and commas for every CDN
  const existing = (headers.get(spec.name) ?? '').split(/[\s,]+/).filter(Boolean);
  const prefixed = [...tags].map((t) => (options.prefix ?? '') + t);
  try {
    const next = cdnCacheTagHeaders([...existing, ...prefixed], cdn);
    headers.delete(spec.name);
    for (const [name, value] of Object.entries(next)) headers.set(name, value);
    return 'tagged';
  } catch (error) {
    if (!(error instanceof CacheTagOverflowError)) throw error;
    const cacheControl = options.overflowCacheControl ?? 'no-store';
    overflowed.set(headers, cacheControl);
    enforceOverflow(headers, cacheControl);
    return 'overflow';
  }
}
