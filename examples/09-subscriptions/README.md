# 09: Subscriptions

**Shows:** `ExponentialClient.subscribe()`, `SubscribeOptions` (`signal`, `lastEventId`, `reconnect`),
`SubscriptionEvent`, and the stream parser `readEventStream()`.

```bash
npm run build && npm run examples -- 09
```

- The client posts the subscription to `/api/graphql/subscribe` and reads `text/event-stream` (graphql-sse, distinct
  connections). It can send an `Authorization` header, which a browser `EventSource` cannot.
- The server ends every stream after `SubscriptionMaxDuration` (280 s by default). The client opens it again with
  `Last-Event-ID`, so nothing the event journal still holds is missed.
- Anonymous subscriptions are off by default on the server (`AnonymousSubscriptions=disabled`): sign in with a key
  (servers) or an OAuth token (visitors).
- Keep `event.id` if your process restarts, and pass it back as `lastEventId`.

See [docs/subscriptions.md](../../docs/subscriptions.md).
