// Retries with backoff and Retry-After, mutations that are never sent twice, timeouts and AbortSignal.
import assert from 'node:assert/strict';
import {
  backoffDelay,
  createClient,
  ExponentialAbortError,
  ExponentialTimeoutError,
  gql,
  parseRetryAfter,
} from '@exponentialcms/client';
import { mockSite, show } from '../_mock/site.js';

let flaky = 0;
const site = mockSite({
  operations: {
    // fails twice with a 503, then answers
    Flaky: () => (++flaky < 3 ? { status: 503, text: 'Service Unavailable' } : { data: { ok: true } }),
    // a rate limit that asks for one second
    Busy: () => ({ status: 429, headers: { 'Retry-After': '1' }, errors: [{ message: 'slow down', extensions: { code: 'RATE_LIMITED' } }] }),
    Publish: () => ({ status: 503, text: 'Service Unavailable' }),
    Slow: () => new Promise((resolve) => setTimeout(() => resolve({ data: { ok: true } }), 500)),
  },
});
const url = 'https://demo.example.com';
const client = createClient({ url, fetch: site.fetch, retry: { attempts: 3, baseDelayMs: 5, maxDelayMs: 50 } });

// 1. a query is retried on 502/503/504, network errors and timeouts
const ok = await client.request<{ ok: boolean }>(gql`query Flaky { ok }`);
assert.equal(ok.ok, true);
assert.equal(flaky, 3);

// 2. a Retry-After longer than maxDelayMs is not waited for: the error is thrown at once
await assert.rejects(client.request(gql`query Busy { ok }`), { name: 'ExponentialRateLimitError' });
assert.equal(site.requests.filter((r) => r.operationName === 'Busy').length, 1);

// 3. a mutation is sent once, unless retryMutations: true
await assert.rejects(client.request(gql`mutation Publish { publishDraft(id: 1, version: 2) { status } }`), { name: 'ExponentialHttpError' });
assert.equal(site.requests.filter((r) => r.operationName === 'Publish').length, 1);

// 4. timeouts: per attempt; retry: false makes it one attempt
const impatient = client.with({ timeoutMs: 50, retry: false });
await assert.rejects(impatient.request(gql`query Slow { ok }`), (e) => e instanceof ExponentialTimeoutError);

// 5. your own AbortSignal ends the request (and any wait between retries)
const controller = new AbortController();
setTimeout(() => controller.abort(), 20);
await assert.rejects(client.request(gql`query Slow { ok }`, undefined, { signal: controller.signal }), (e) => e instanceof ExponentialAbortError);

// 6. the helpers the client uses, for code of your own
assert.equal(parseRetryAfter('120'), 120_000);
assert.equal(parseRetryAfter('Wed, 21 Oct 2015 07:28:00 GMT', Date.parse('Wed, 21 Oct 2015 07:27:00 GMT')), 60_000);
assert.equal(parseRetryAfter('soon'), undefined);
const ceiling = backoffDelay(3, { attempts: 5, baseDelayMs: 250, maxDelayMs: 10_000, retryMutations: false }, () => 1);
show('third retry waits at most', ceiling, 'ms');
assert.equal(ceiling, 1000);
