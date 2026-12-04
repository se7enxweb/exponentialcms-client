# Errors and retries

**What this is.** Every error `@exponentialcms/client` throws, every error code the server sends, what the client
retries on its own, and what you should do about each case. **When to use it.** Writing error handling, deciding
retry settings, or reading an error in a log.

Quick example:

```ts
import { ExponentialError, ExponentialGraphQLError, ExponentialRateLimitError } from '@exponentialcms/client';

try {
  await client.request('{ node(urlAlias: "about") { name } }');
} catch (error) {
  if (error instanceof ExponentialGraphQLError && error.hasCode('FORBIDDEN')) {
    // the user may not do that
  } else if (error instanceof ExponentialRateLimitError) {
    // try again in error.retryAfterMs
  } else if (error instanceof ExponentialError) {
    console.error(error.kind, error.status, error.requestId);
  } else {
    throw error; // not from the client: a bug of your own
  }
}
```

## The rule

Every error the client throws for a request is an `ExponentialError`. Tell them apart by `instanceof` or by `kind`,
and GraphQL errors by their server `codes`. **Never by `message`**: messages are translated (`Accept-Language`) and
their wording may change in any version.

## The error classes

| Class | `kind` | `status` | When | Retried (queries) |
|---|---|---|---|---|
| `ExponentialGraphQLError` | `graphql` | the HTTP status (usually 200) | the answer has `errors` and `allowPartial` is off | no |
| `ExponentialHttpError` | `http` | the status | a non-2xx answer without a GraphQL body | 502, 503, 504 only |
| `ExponentialRateLimitError` | `rate-limited` | 429 | the API's rate limit or the request shield's budget | when `Retry-After` is at most `maxDelayMs` (or absent) |
| `ExponentialShieldChallengeError` | `shield-challenge` | 429 | the request shield's browser check (`Request-Shield-Challenge`) | never |
| `ExponentialNetworkError` | `network` | none | no answer: DNS, TLS, connection reset | yes |
| `ExponentialTimeoutError` | `timeout` | none | no answer within `timeoutMs` | yes |
| `ExponentialAbortError` | `aborted` | none | your `signal` aborted | never |
| `ExponentialInvalidResponseError` | `invalid-response` | the status | a 2xx that is not a GraphQL answer; a subscription event that is not JSON | no |

Fields every error has: `kind`, `status` (`undefined` without an answer), `requestId` (from `X-Request-Id`, when the
server answered), `message`, `name`, and `cause` where there was one (network errors, aborts).

Extra fields:

| Class | Field | |
|---|---|---|
| `ExponentialGraphQLError` | `errors: GraphQLErrorEntry[]` | the entries as sent: `message`, `locations`, `path`, `extensions` |
| | `data: unknown` | partial data, when the server answered some fields |
| | `codes: string[]` | the `extensions.code` of each entry (`UNKNOWN` when missing) |
| | `hasCode(code): boolean` | |
| `ExponentialHttpError` | `body: string` | the first 2000 characters of the answer |
| `ExponentialRateLimitError` | `retryAfterMs: number \| undefined` | the server's `Retry-After` in milliseconds |

Errors that are **not** `ExponentialError`, all thrown synchronously by a constructor or a helper because of a
programming mistake: `TypeError` from `createClient` (no `url`, no `fetch`), `apiKey` (not `expk_`),
`createWebhookReceiver`, `createPreviewHandler`, `cdnCacheTagHeaders` and `applyCacheTags` (bad prefix),
`extractFiles` (variables that refer to themselves); `RangeError` subclasses `CacheTagOverflowError` and
`BodyTooLargeError` from the web helpers.

## Server error codes

`ExponentialGraphQLError.codes` holds the server's `extensions.code`. They are a **stable contract** of the server:
a code keeps its name and meaning; new codes may be added, so always have a default branch.

| Code | Meaning | What to do |
|---|---|---|
| `PARSE` | the query is not valid GraphQL | fix the query; test queries at build time |
| `VALIDATION` | the query does not fit the schema (unknown field, wrong type) | regenerate types; the site's classes changed (compare `schemaHash`) |
| `BAD_USER_INPUT` | a wrong argument (two of `id`/`urlAlias`, a foreign cursor, an unknown image alias) | fix the variables |
| `DEPTH_LIMIT` | nested deeper than `MaxDepth` (12) | flatten the query, or split it |
| `COMPLEXITY_LIMIT` | more complex than `MaxComplexity` (1000) | lower `limit`/`first` of nested lists |
| `INTROSPECTION_DISABLED` | the request may not read the schema | sign in with a key (codegen) |
| `DISABLED` | the API is off in this siteaccess (HTTP 404), or mutations are off | switch it on, or use the right siteaccess |
| `FORBIDDEN` | the policies refuse it; an anonymous mutation; a key without `graphql:write`; a bad preview token | sign in as a user who may; check the key's scopes |
| `NOT_FOUND` | a mutation on content that is not there or not readable | check the id; a query answers such content `null` instead |
| `INTERNAL` | an error in the server's code (HTTP 503 when the library is missing) | report it with the `requestId` |
| `PERSISTED_QUERY_NOT_FOUND` | no persisted query has this id | store it: `exp:graphql:persist --apply` |
| `PERSISTED_QUERY_NOT_SUPPORTED` | persisted queries are off | send the query text |
| `PERSISTED_QUERY_REQUIRED` | only persisted queries are accepted here | persist the query; call it with `persisted()` |
| `RATE_LIMITED` | over the rate limit (HTTP 429) | thrown as `ExponentialRateLimitError` |
| `SUBSCRIPTION_LIMIT` | too many open subscriptions (HTTP 429) | close streams you do not need |

A query that reads content the user may not see does **not** fail: the field is `null` and lists leave the item out.
Check for `null`, not for errors.

## Partial answers

GraphQL can answer some fields and fail others. By default any error throws. With `allowPartial: true` you get both:

```ts
const result = await client.execute<{ a: { name: string } | null; b: { name: string } | null }>(
  '{ a: node(id: 2) { name } b: node(id: 99999) { name } }',
  undefined,
  { allowPartial: true },
);
for (const entry of result.errors ?? []) {
  console.warn(entry.path?.join('.'), entry.extensions?.code);
}
console.log(result.data.a?.name);
```

`ExponentialGraphQLError.data` also carries partial data when you do throw.

## What the client retries

A **query** (and a persisted query) is sent again, up to `retry.attempts` attempts in all, after:

| Failure | Wait |
|---|---|
| network error | backoff |
| timeout | backoff |
| HTTP 502, 503, 504 | backoff |
| HTTP 429 with `Retry-After` up to `maxDelayMs` | exactly `Retry-After` |
| HTTP 429 without `Retry-After` | backoff, if at most `maxDelayMs` |

Not retried: GraphQL errors, every other status, the shield's browser check, aborts, invalid answers, and the 429
whose `Retry-After` is longer than `maxDelayMs` (thrown at once so your code can schedule it).

**Backoff** is full jitter: before retry *n* the client waits a random time between 0 and
`min(maxDelayMs, baseDelayMs * 2^(n-1))`. With the defaults (3 attempts, 250 ms, 10 s) a failing query costs at most
about 750 ms of waiting plus three timeouts.

A **mutation** is sent once. A mutation that timed out may still have run on the server, and running it twice could
create two objects. Set `retryMutations: true` only when every mutation you send is idempotent (for example
`publishDraft` of a fixed version, or `createContent` with a fixed `remoteId`: the server refuses a remote id that is
already taken with `BAD_USER_INPUT` ("The remote id ... is taken."), so a retried create cannot make a second object.
Your code must then treat that error on a retry as "already created").

A 401 is a separate path: see [authentication.md](authentication.md#refresh-after-a-401).

## Timeouts and cancelling

`timeoutMs` (30 s) limits **one attempt**, reading the body included. Worst case for a query is roughly
`attempts * timeoutMs + waits`. For a hard deadline across all attempts, pass a signal:

```ts
const signal = AbortSignal.timeout(5_000); // the whole request, retries included
await client.request('{ siteaccess { name } }', undefined, { signal });
```

An abort while waiting between retries ends the wait at once with `ExponentialAbortError`.

## Logging errors

Log `kind`, `status`, `requestId` and `codes`, never variables or headers wholesale (they may hold personal data or
credentials):

```ts
import { ExponentialError, ExponentialGraphQLError } from '@exponentialcms/client';

function logError(error: unknown): void {
  if (!(error instanceof ExponentialError)) throw error;
  console.error(JSON.stringify({
    kind: error.kind,
    status: error.status,
    requestId: error.requestId,
    codes: error instanceof ExponentialGraphQLError ? error.codes : undefined,
  }));
}
```

The site's administrators find the request in their logs by `requestId`.

## Mapping errors to HTTP answers of your own

A server rendering pages usually answers:

| Client error | Your page |
|---|---|
| a query answered `node: null` | 404 |
| `ExponentialGraphQLError` with `FORBIDDEN` | 403, or a sign-in page |
| `ExponentialRateLimitError` | 503 with `Retry-After` |
| `network`, `timeout`, `http` 5xx | 503 (and serve a stale copy if you have one) |
| `VALIDATION`, `PARSE` | 500: a deploy problem; alert |
