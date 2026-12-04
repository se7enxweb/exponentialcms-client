# Subscriptions (deep dive)

**What this is.** Everything about `client.subscribe()`: the protocol, reconnecting, resuming, stopping, rights,
limits and failure handling. **When to use it.** Live dashboards, editor tools, and servers that react to content
changes without a public webhook URL.

Quick example:

```ts
import { apiKey, createClient } from '@exponentialcms/client';

const client = createClient({ url: 'https://www.example.com', auth: apiKey(process.env['EXPONENTIAL_API_KEY'] ?? 'expk_missing') });
for await (const event of client.subscribe<{ contentPublished: { objectId: number; content: { name: string } | null } }>(
  'subscription { contentPublished(classes: ["ng_article"]) { objectId content { name } } }',
)) {
  console.log(event.id, event.data.contentPublished.content?.name);
}
```

## Webhooks or subscriptions?

| | Webhooks | Subscriptions |
|---|---|---|
| Who listens | a server with a public URL | anything that can open an outgoing connection |
| Delivery | at least once, retried for hours | while the stream is open; resumes from the journal |
| Rights | sent regardless of policies (set up by an administrator) | each event checked against the subscriber's policies |
| Cost on the server | a cronjob sends them | one PHP process per open stream |
| Best for | cache purges, rebuilds, integrations | live views, tools, servers behind a firewall |

## The protocol

`subscribe()` posts the subscription to `<url>/api/graphql/subscribe` with `Accept: text/event-stream` and reads the
answer as Server-Sent Events (the graphql-sse protocol, "distinct connections"):

```text
: subscribed
event: next
id: 4.182211
data: {"data":{"contentPublished":{"objectId":312}}}

: heartbeat
event: complete
```

- `next` events carry the data; the client yields them.
- `complete` ends the subscription; the loop ends.
- comments (`: heartbeat`, every 15 s) keep proxies from closing the stream; the client skips them.
- the `id` is the event's position in the journal; the client remembers the last one.

Because it uses `fetch`, the client can send `Authorization`, which a browser `EventSource` cannot.

## The fields

| Field | Events |
|---|---|
| `contentEvents(events: [...], classes, parentId, subtreeId)` | the kinds named (none: every kernel kind); package kinds only when named, with dots as underscores (`shop_order_paid`) |
| `contentPublished(classes, parentId, subtreeId)` | `publish`, `update` |
| `contentUpdated(...)` | `update` |
| `contentDeleted(...)` | `trash`, `delete` (`content` is `null`) |
| `contentMoved(...)` | `move` |
| `contentHidden(...)` | `hide`, `reveal` |

`classes` filters by class identifier, `parentId` by direct parent, `subtreeId` by any ancestor. Each answers a
`ContentEvent` with `content`, the content as it is now (any field of the schema). One field per subscription.

## Reconnecting and resuming

The server ends every stream after `SubscriptionMaxDuration` (280 s), or after `SubscriptionIdleTimeout`. The client
then opens it again with `Last-Event-ID: <last id>`, and the server sends every event the journal still has after that
id. Nothing is lost unless the journal rotated past it (it keeps 3 files of 5 MB).

| Situation | What the client does |
|---|---|
| the stream ends normally | reconnects at once, with `Last-Event-ID` |
| the connection drops mid-stream | backs off (as retries), reconnects with `Last-Event-ID` |
| 502, 503, 504 when opening | backs off and tries again, up to `retry.attempts` failures in a row |
| 429 with `Retry-After` up to `maxDelayMs` | waits and tries again |
| 401 and the auth strategy can refresh | refreshes once and reopens |
| a stream that ends at once without any event | counted as a failure; after `retry.attempts` in a row throws `ExponentialInvalidResponseError` |
| an `errors` payload in an event | throws `ExponentialGraphQLError` |
| any other HTTP status | throws |

A successful stream that delivered events resets the failure count.

To survive a restart of your own process, store `event.id` and pass it back:

```ts
declare function loadLastId(): Promise<string | undefined>;
declare function saveLastId(id: string): Promise<void>;

const lastEventId = await loadLastId();
for await (const event of client.subscribe('subscription { contentEvents { event objectId } }', undefined, lastEventId ? { lastEventId } : {})) {
  // handle the event, then remember it
  if (event.id) await saveLastId(event.id);
}
```

## Stopping

```ts
const controller = new AbortController();
const loop = (async () => {
  for await (const event of client.subscribe('subscription { contentEvents { event } }', undefined, { signal: controller.signal })) {
    console.log(event.data);
  }
})();
setTimeout(() => controller.abort(), 60_000);
await loop; // ends without an error
```

Leaving the loop (`break`, `return`, an exception) also cancels the stream: the client closes the connection, so no
PHP process stays busy on the server.

## Rights and limits

- Every event is checked when it happens against the subscriber's policies; a trashed object is judged by what the
  event recorded. A user who loses a right stops getting those events at once.
- Anonymous subscriptions are off by default (`AnonymousSubscriptions=disabled`): sign in.
- Limits: 200 open streams per installation, 5 per user, 10 per IP address. Past them: `429` with
  `SUBSCRIPTION_LIMIT`.

## Deployment notes

- A reverse proxy in front of the site must not buffer `text/event-stream` and must keep the connection open for 280 s.
- Each stream holds a PHP-FPM child (or a Velocity worker) on the server. Keep the number of streams low: one per
  server process, fanned out to your clients.
- In the browser, close the subscription when the component unmounts (abort its signal).

## The parser on its own

`readEventStream(body, signal?)` is the SSE parser the client uses, exported for streams you open yourself. It handles
CRLF, LF and CR line endings (also split across chunks), multi-line `data`, `id` and comments, and cancels the body when
you stop early.
