// Read a request body with a hard size limit (webhooks, form posts), declared or streamed.
import assert from 'node:assert/strict';
import { BodyTooLargeError, readBodyLimited } from '@exponentialcms/client';
import { show } from '../_mock/site.js';

const small = new Request('https://front.example.com/hook', { method: 'POST', body: 'hello' });
const bytes = await readBodyLimited(small, 1024);
show(new TextDecoder().decode(bytes));
assert.equal(bytes.byteLength, 5);

// a declared Content-Length over the limit is refused before anything is read
const declared = new Request('https://front.example.com/hook', { method: 'POST', body: 'x'.repeat(10), headers: { 'Content-Length': '10' } });
await assert.rejects(readBodyLimited(declared, 4), (e) => e instanceof BodyTooLargeError && e.limitBytes === 4);

// a stream without Content-Length is cut off as soon as it passes the limit
const stream = new ReadableStream<Uint8Array>({
  pull(controller) {
    controller.enqueue(new Uint8Array(1024));
  },
});
const endless = new Request('https://front.example.com/hook', { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
await assert.rejects(readBodyLimited(endless, 4096), BodyTooLargeError);

// no body at all
assert.equal((await readBodyLimited(new Request('https://front.example.com/hook'))).byteLength, 0);
