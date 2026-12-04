// The routes of a draft preview: enter with a token, read it on pages, leave.
import assert from 'node:assert/strict';
import {
  createClient,
  createPreviewExitHandler,
  createPreviewHandler,
  PREVIEW_COOKIE,
  previewTokenFromRequest,
  readCookie,
  safeRedirectPath,
} from '@exponentialcms/client';
import { mockSite, show } from '../_mock/site.js';

const site = mockSite({
  operations: {
    ExponentialPreviewCheck: (request) =>
      request.variables?.['token'] === 'exp1.valid'
        ? { data: { preview: { id: 59338 } } }
        : { data: { preview: null }, errors: [{ message: 'The preview token is not valid.', extensions: { code: 'FORBIDDEN' } }] },
  },
});
const client = createClient({ url: 'https://cms.example.com', fetch: site.fetch });

// GET /api/preview?token=...&to=/news
const preview = createPreviewHandler({ client, maxAgeSeconds: 600 });
const entered = await preview(new Request('https://www.example.com/api/preview?token=exp1.valid&to=/news'));
show(entered.status, entered.headers.get('Location'), entered.headers.get('Set-Cookie'));
assert.equal(entered.status, 307);
assert.equal(entered.headers.get('Location'), '/news');
assert.equal(entered.headers.get('Set-Cookie'), `${PREVIEW_COOKIE}=exp1.valid; Path=/; HttpOnly; SameSite=Lax; Max-Age=600; Secure`);
assert.equal(entered.headers.get('Cache-Control'), 'no-store');

// a refused token, a missing one, another host as target
assert.equal((await preview(new Request('https://www.example.com/api/preview?token=exp1.forged'))).status, 401);
assert.equal((await preview(new Request('https://www.example.com/api/preview'))).status, 400);
const offsite = await preview(new Request('https://www.example.com/api/preview?token=exp1.valid&to=//evil.example'));
assert.equal(offsite.headers.get('Location'), '/');

// on a page: the token of the cookie, if any (then read the draft with preview(token:) and send the page private)
const page = new Request('https://www.example.com/news', { headers: { Cookie: `theme=dark; ${PREVIEW_COOKIE}=exp1.valid` } });
assert.equal(previewTokenFromRequest(page), 'exp1.valid');
assert.equal(readCookie(page.headers.get('Cookie'), 'theme'), 'dark');

// GET /api/preview/exit?to=/news
const exit = createPreviewExitHandler();
const left = exit(new Request('https://www.example.com/api/preview/exit?to=/news'));
assert.match(left.headers.get('Set-Cookie') ?? '', /Max-Age=0/);

// the redirect guard on its own
assert.equal(safeRedirectPath('/news?page=2#top'), '/news?page=2#top');
assert.equal(safeRedirectPath('https://evil.example/'), '/');
assert.equal(safeRedirectPath('/\\evil.example'), '/');
assert.equal(safeRedirectPath('/..//evil.example'), '/');
