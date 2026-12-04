# Middleware (deep dive)

**What this is.** The hooks of `ClientOptions.middleware`: when each runs, what it may change, and recipes for
logging, tracing, metrics and redaction. **When to use it.** Observability, header injection, and debugging.

Quick example:

```ts
import { createClient, type Middleware } from '@exponentialcms/client';

const log: Middleware = {
  onResponse: ({ request, status, durationMs }) => console.log(request.operationName ?? 'query', status, `${durationMs} ms`),
  onError: (error) => console.error(error.kind, error.requestId),
};
const client = createClient({ url: 'https://www.example.com', middleware: [log] });
```

## The hooks

| Hook | Called | Receives | May |
|---|---|---|---|
| `onRequest(context)` | before each attempt is sent, after headers are assembled | `RequestContext`: `url`, `method`, `headers`, `body`, `attempt`, `operationName` | change `headers` |
| `onResponse(context)` | after each answer arrived and its body was read, before it is judged | `ResponseContext`: `request`, `status`, `headers`, `durationMs` | read |
| `onError(error, context)` | after each failed attempt, before the retry decision | the `ExponentialError` and the `RequestContext` | read |

- All hooks may be `async`; the client awaits them in order.
- They run for `request()`, `execute()` and `persisted()`. `subscribe()` does **not** call middleware.
- `onResponse` runs for every answer, including 4xx, 5xx and answers with GraphQL errors; `onError` follows when the
  answer is a failure.
- A hook that throws changes the outcome, so catch inside your hooks:
  - an error thrown by `onRequest` fails the request at once with that error (not wrapped, not retried);
  - an error thrown by `onResponse` is wrapped as an `ExponentialNetworkError` and, for a query, retried like one;
  - an error thrown by `onError` replaces the original failure and is thrown as it is.
- The body in `RequestContext` is the JSON string, or `FormData` for uploads, or `undefined` for `GET` (the query is
  in `url`).

## Ordering

Middleware runs in array order for each hook. Put header-adding middleware first, then logging (so the log sees the
final headers).

## Recipes

Tracing (W3C trace context):

```ts
import type { Middleware } from '@exponentialcms/client';

declare function currentTraceparent(): string | undefined;
const tracing: Middleware = {
  onRequest(context) {
    const traceparent = currentTraceparent();
    if (traceparent) context.headers['traceparent'] = traceparent;
  },
};
```

Metrics:

```ts
import type { Middleware } from '@exponentialcms/client';

declare const histogram: { observe(labels: Record<string, string>, value: number): void };
const metrics: Middleware = {
  onResponse({ request, status, durationMs, headers }) {
    histogram.observe({ operation: request.operationName ?? 'anonymous', status: String(status), cache: headers.get('X-GraphQL-Cache') ?? 'none' }, durationMs);
  },
};
```

Logging without secrets:

```ts
import type { Middleware } from '@exponentialcms/client';

const SECRET = /^(authorization|cookie|x-api-key)$/i;
const safeLog: Middleware = {
  onRequest(context) {
    const headers = Object.fromEntries(Object.entries(context.headers).map(([k, v]) => [k, SECRET.test(k) ? '[redacted]' : v]));
    console.debug(context.method, context.url, context.attempt, headers);
  },
};
```

Counting retries:

```ts
import type { Middleware } from '@exponentialcms/client';

let retries = 0;
const retryCounter: Middleware = {
  onRequest(context) {
    if (context.attempt > 1) retries++;
  },
};
```

## What middleware is not for

- changing variables or the query: build the right request instead;
- caching: use `cacheTags` and a cache around `execute()` ([caching.md](caching.md));
- authentication: use an `AuthStrategy`, which also handles the refresh after a 401.
