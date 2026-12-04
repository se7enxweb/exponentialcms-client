import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CacheTagOverflowError,
  ExponentialGraphQLError,
  cdnCacheTagHeaders,
  createPreviewExitHandler,
  createPreviewHandler,
  imageAttributes,
  previewTokenFromRequest,
  readCookie,
  safeImageUrl,
  safeRedirectPath,
} from '../src/index.js';

test('safeRedirectPath keeps paths of this site only', () => {
  assert.equal(safeRedirectPath('/news?a=1#x'), '/news?a=1#x');
  for (const bad of ['//evil.com', '/..//evil.com', '/\\evil.com', '/\t/evil.com', 'https://evil.com', 'evil', '', null, undefined]) {
    assert.equal(safeRedirectPath(bad), '/', String(bad));
  }
});

test('safeImageUrl refuses scripts and other hosts without a scheme', () => {
  assert.equal(safeImageUrl('/var/a.jpg'), '/var/a.jpg');
  assert.equal(safeImageUrl('https://x/a.jpg'), 'https://x/a.jpg');
  for (const bad of ['javascript:alert(1)', ' java\tscript:x', 'data:image/png;base64,x', '//evil.com/a.jpg', '\\\\evil.com/a']) {
    assert.equal(safeImageUrl(bad), null, bad);
  }
});

test('imageAttributes builds src, size and srcset from the aliases', () => {
  const image = {
    alt: 'A',
    variations: [
      { alias: 'small', url: '/s.jpg', width: 100, height: 50 },
      { alias: 'large', url: '/l.jpg', width: 800, height: 400 },
      { alias: 'bad', url: '/b c.jpg', width: 300, height: 1 },
      { alias: 'js', url: 'javascript:x', width: 400, height: 1 },
    ],
  };
  assert.deepEqual(imageAttributes(image, 'small', { srcSetAliases: ['small', 'large', 'bad', 'js', 'none'], sizes: '50vw' }), {
    src: '/s.jpg',
    alt: 'A',
    width: 100,
    height: 50,
    srcset: '/s.jpg 100w, /l.jpg 800w',
    sizes: '50vw',
  });
  assert.equal(imageAttributes(image, 'js'), null);
  assert.equal(imageAttributes(null, 'small'), null);
  assert.deepEqual(imageAttributes({ variations: [{ alias: 'a', url: '/a', width: null, height: null }] }, 'a', { alt: 'x' }), { src: '/a', alt: 'x' });
});

test('readCookie and previewTokenFromRequest', () => {
  assert.equal(readCookie('a=1; exp_preview=abc.def; b=2', 'exp_preview'), 'abc.def');
  assert.equal(readCookie('xexp_preview=1', 'exp_preview'), undefined);
  assert.equal(previewTokenFromRequest(new Request('https://x/', { headers: { Cookie: 'exp_preview=ok-1.2' } })), 'ok-1.2');
  assert.equal(previewTokenFromRequest(new Request('https://x/', { headers: { Cookie: 'exp_preview=<script>' } })), undefined);
});

test('createPreviewHandler checks the token, sets the cookie and redirects on this site', async () => {
  const seen: unknown[] = [];
  const client = {
    async request<T>(_d: unknown, v?: Record<string, unknown>): Promise<T> {
      seen.push(v);
      if (v?.['token'] === 'good') return { preview: { id: 1 } } as T;
      if (v?.['token'] === 'none') return { preview: null } as T;
      if (v?.['token'] === 'old') throw new ExponentialGraphQLError([{ message: 'expired' }], null);
      throw new Error('network down');
    },
  };
  const handler = createPreviewHandler({ client });
  const ok = await handler(new Request('https://site.test/api/preview?token=good&to=/..//evil.com'));
  assert.equal(ok.status, 307);
  assert.equal(ok.headers.get('Location'), '/');
  assert.match(ok.headers.get('Set-Cookie') ?? '', /^exp_preview=good; Path=\/; HttpOnly; SameSite=Lax; Max-Age=600; Secure$/);
  assert.equal(ok.headers.get('Cache-Control'), 'no-store');
  const to = await handler(new Request('http://site.test/p?token=good&to=/news'));
  assert.equal(to.headers.get('Location'), '/news');
  assert.doesNotMatch(to.headers.get('Set-Cookie') ?? '', /Secure/);
  assert.equal((await handler(new Request('https://s/p?token=none'))).status, 401);
  assert.equal((await handler(new Request('https://s/p?token=old'))).status, 401);
  assert.equal((await handler(new Request('https://s/p?token=down'))).status, 503);
  assert.equal((await handler(new Request('https://s/p?token=a;b'))).status, 400);
  assert.equal((await handler(new Request('https://s/p'))).status, 400);
  assert.equal((await handler(new Request('https://s/p?token=good', { method: 'POST' }))).status, 405);
  assert.equal(seen.length, 5);
  assert.throws(() => createPreviewHandler({ client, maxAgeSeconds: Number.NaN }), /finite/);
  assert.throws(() => createPreviewHandler({ client, cookieName: 'a;b' }), /cookie name/);
  assert.throws(() => createPreviewHandler({ client, path: '/a;b' }), /cookie path/);
});

test('createPreviewExitHandler drops the cookie', () => {
  const r = createPreviewExitHandler()(new Request('https://s/x?to=//evil'));
  assert.equal(r.headers.get('Location'), '/');
  assert.match(r.headers.get('Set-Cookie') ?? '', /exp_preview=; .*Max-Age=0/);
});

test('cdnCacheTagHeaders writes the header of each CDN', () => {
  assert.deepEqual(cdnCacheTagHeaders(['c1', 'l2', 'c1'], 'cloudflare'), { 'Cache-Tag': 'c1,l2' });
  assert.deepEqual(cdnCacheTagHeaders(['c1', 'l2'], 'fastly', 'site_'), { 'Surrogate-Key': 'site_c1 site_l2' });
  assert.deepEqual(cdnCacheTagHeaders(['c1', 'a b', 'x,y'], 'netlify'), { 'Netlify-Cache-Tag': 'c1' });
  assert.deepEqual(cdnCacheTagHeaders(['ez-all'], 'akamai'), { 'Edge-Cache-Tag': 'ez-all' });
  assert.deepEqual(cdnCacheTagHeaders(['c1']), { 'X-Exponential-Cache-Tags': 'c1' });
  assert.deepEqual(cdnCacheTagHeaders([], 'cloudflare'), {});
});

test('imageAttributes: srcset widths are positive integers, alt falls back when empty', () => {
  const image = {
    alt: '',
    variations: [
      { alias: 'a', url: '/a.jpg', width: 10, height: 10 },
      { alias: 'neg', url: '/n.jpg', width: -3, height: 1 },
      { alias: 'frac', url: '/f.jpg', width: 1.5, height: 1 },
      { alias: 'ctl', url: '/c\u0001.jpg', width: 20, height: 1 },
    ],
  };
  const attrs = imageAttributes(image, 'a', { srcSetAliases: ['a', 'neg', 'frac', 'ctl'], alt: 'fallback' });
  assert.equal(attrs?.srcset, '/a.jpg 10w');
  assert.equal(attrs?.alt, 'fallback');
});

test('cdnCacheTagHeaders refuses what a CDN would read only in part', () => {
  const many = Array.from({ length: 3000 }, (_, i) => `c${i}`);
  assert.throws(() => cdnCacheTagHeaders(many, 'fastly'), CacheTagOverflowError);
  assert.throws(() => cdnCacheTagHeaders(['c1'], 'cloudflare', 'a b'), /prefix/);
  const long = 'x'.repeat(129);
  assert.deepEqual(cdnCacheTagHeaders([long, 'c1'], 'akamai'), { 'Edge-Cache-Tag': 'c1' });
  assert.deepEqual(cdnCacheTagHeaders([long], 'cloudflare'), { 'Cache-Tag': long });
});
