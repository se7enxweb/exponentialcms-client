# 12: A webhook receiver

**Shows:** `createWebhookReceiver()`, `WebhookReceiverOptions`, `WebhookOutcome`, `webhookResponse()`,
`tagsForEvent()`, `sdkEventName()`, `ContentEvent`.

```bash
npm run build && npm run examples -- 12
```

The receiver takes a Web `Request` and returns an outcome; `webhookResponse()` turns the outcome into a `Response`.

| Outcome | When |
|---|---|
| `204` with `tags` and `name` | verified, new delivery, `invalidate()` done |
| `200` `duplicate` | a delivery id seen before (the sender retried) |
| `400` | not JSON, or no `data.contentEvent` (the end point must use `Payload=event`) |
| `401` | `missing`, `stale_timestamp` or `bad_signature` |
| `405` | not a `POST` |
| `413` | the body is larger than `maxBodyBytes` (1 MiB) |

If `invalidate()` throws, the receiver throws too, the route answers `500`, and Exponential retries the delivery
later. The failed delivery is **not** remembered, so the retry is processed. Set it up on the server with:

```bash
./console exp:graphql:webhooks --add=front --url=https://front.example.com/api/revalidate \
    --events=publish,update,move,hide,reveal,trash,delete,clear --apply
```
