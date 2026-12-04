// Hooks around every request: logging, tracing headers, timing, error reporting.
import assert from 'node:assert/strict';
import { createClient, gql, type Middleware } from '@exponentialcms/client';
import { mockSite, show } from '../_mock/site.js';

const site = mockSite({
  operations: {
    Home: () => ({ data: { node: { name: 'Home' } } }),
    Broken: () => ({ errors: [{ message: 'Cannot query field "nope" on type "Content".', extensions: { code: 'VALIDATION' } }] }),
  },
});

const log: string[] = [];
const timings: number[] = [];
const reported: string[] = [];

// Adds a W3C trace header to every attempt, and logs the operation and attempt number.
const tracing: Middleware = {
  onRequest(context) {
    context.headers['traceparent'] = `00-${'4bf92f3577b34da6a3ce929d0e0e4736'}-${context.attempt.toString(16).padStart(16, '0')}-01`;
    log.push(`${context.method} ${context.operationName ?? '(anonymous)'} attempt ${context.attempt}`);
  },
};
// Records how long the server took, and the status.
const metrics: Middleware = {
  onResponse(context) {
    timings.push(context.durationMs);
    log.push(`status ${context.status} schema ${context.headers.get('X-GraphQL-Schema')}`);
  },
};
// Reports failures with the request id, for the site's administrators.
const reporting: Middleware = {
  onError(error) {
    reported.push(`${error.kind} ${error.requestId ?? ''}`);
  },
};

const client = createClient({ url: 'https://demo.example.com', fetch: site.fetch, middleware: [tracing, metrics, reporting] });
await client.request(gql`query Home { node(id: 2) { name } }`, undefined, { operationName: 'Home' });
await client.request(gql`query Broken { node(id: 2) { nope } }`).catch(() => undefined);

show(log, reported);
assert.equal(site.requests[0]?.headers.get('traceparent')?.startsWith('00-'), true);
assert.deepEqual(log.slice(0, 2), ['POST Home attempt 1', 'status 200 schema 50c68965a5da']);
assert.equal(timings.length, 2);
assert.equal(reported.length, 1);
assert.match(reported[0] ?? '', /^graphql [0-9a-f]{16}$/);
