// Cache tags from the answers of a page into the tag header of a CDN, safely.
import assert from 'node:assert/strict';
import {
  applyCacheTags,
  CACHE_TAG_HEADER,
  CacheTagOverflowError,
  CDN_CACHE_CONTROL_HEADERS,
  CDN_TAG_HEADERS,
  cdnCacheTagHeaders,
  isPrivateCacheControl,
  makePrivate,
  parseCacheTags,
} from '@exponentialcms/client';
import { show } from '../_mock/site.js';

// parse the header of an answer (ClientResult.cacheTags already holds this)
const tags = parseCacheTags('ez-all c58 ct1 s1 l60 pl2 p2 p60 <script>');
assert.deepEqual(tags, ['ez-all', 'c58', 'ct1', 's1', 'l60', 'pl2', 'p2', 'p60']);
assert.equal(CACHE_TAG_HEADER, 'X-Exponential-Cache-Tags');

// 1. one call: the header of one CDN
show(cdnCacheTagHeaders(tags, 'cloudflare'));
assert.deepEqual(cdnCacheTagHeaders(['c58', 'l60'], 'cloudflare'), { 'Cache-Tag': 'c58,l60' });
assert.deepEqual(cdnCacheTagHeaders(['c58', 'l60'], 'fastly', 'blog-'), { 'Surrogate-Key': 'blog-c58 blog-l60' });
assert.deepEqual(cdnCacheTagHeaders([], 'netlify'), {});

// tags are never cut: too many for one header is an error you handle
const many = Array.from({ length: 4000 }, (_, i) => `c${i}`);
assert.throws(() => cdnCacheTagHeaders(many, 'cloudflare'), CacheTagOverflowError);

// 2. applyCacheTags: merge the tags of every query of a page into the headers of the answer
const page = new Headers({ 'Cache-Control': 'public, s-maxage=300' });
assert.equal(applyCacheTags(page, ['c58', 'l60'], { cdn: 'cloudflare' }), 'tagged');
assert.equal(applyCacheTags(page, ['c312', 'l868'], { cdn: 'cloudflare' }), 'tagged');
assert.equal(page.get('Cache-Tag'), 'c58,l60,c312,l868');

// an answer that is private, sets a cookie, or is not 2xx is never tagged
const draft = new Headers({ 'Cache-Control': 'public, s-maxage=300', 'Set-Cookie': 'exp_preview=abc' });
assert.equal(applyCacheTags(draft, tags, { cdn: 'fastly' }), 'private');
assert.equal(draft.get('Cache-Control'), 'private, no-store');
assert.equal(draft.get('Vary'), 'Cookie');
assert.equal(applyCacheTags(new Headers(), tags, { status: 404 }), 'skipped');

// too many tags: no tag header, no CDN caching, no-store (or your value), remembered for the rest of the answer
const big = new Headers({ 'Cache-Control': 'public, s-maxage=300', 'CDN-Cache-Control': 'max-age=600' });
assert.equal(applyCacheTags(big, many, { cdn: 'cloudflare', overflowCacheControl: 'public, max-age=30' }), 'overflow');
assert.equal(big.get('Cache-Control'), 'public, max-age=30');
assert.equal(big.get('CDN-Cache-Control'), null);
assert.equal(applyCacheTags(big, ['c1'], { cdn: 'cloudflare' }), 'overflow');

// 3. makePrivate and its parts
const signedIn = new Headers({ 'Cache-Tag': 'c1', 'Surrogate-Control': 'max-age=60' });
makePrivate(signedIn);
assert.equal(isPrivateCacheControl(signedIn.get('Cache-Control')), true);
assert.equal(signedIn.has('Cache-Tag') || signedIn.has('Surrogate-Control'), false);
assert.ok(CDN_CACHE_CONTROL_HEADERS.includes('Surrogate-Control'));
assert.deepEqual([...CDN_TAG_HEADERS], ['Cache-Tag', 'Surrogate-Key', 'Netlify-Cache-Tag', 'Edge-Cache-Tag', 'X-Exponential-Cache-Tags']);
