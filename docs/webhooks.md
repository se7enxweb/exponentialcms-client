# Webhooks (deep dive)

**What this is.** Receiving Exponential's webhooks: setting up an end point, the request format, verification,
de-duplication, the ready-made receiver, and recipes for common frameworks. **When to use it.** Purging caches,
rebuilding sites or syncing other systems when content changes.

Quick example, a complete route:

```ts
import { createWebhookReceiver, webhookResponse } from '@exponentialcms/client';

const receive = createWebhookReceiver({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: (tags) => tags.forEach(revalidateTag),
});

export async function POST(incoming: Request): Promise<Response> {
  return webhookResponse(await receive(incoming));
}
```

## 1. Set up the end point on the server

```bash
./console exp:graphql:webhooks --add=front --url=https://front.example.com/api/revalidate \
    --events=publish,update,move,hide,reveal,trash,delete,clear --siteaccess=site
./console exp:graphql:webhooks --add=front --url=https://front.example.com/api/revalidate \
    --events=publish,update,move,hide,reveal,trash,delete,clear --siteaccess=site --apply
```

The second command writes the settings and prints the **signing secret once**. Put it into your front end's secret
store as `EXPONENTIAL_WEBHOOK_SECRET`. Test with `./console exp:graphql:webhooks --test=front --apply` (a `ping`).

| Option | |
|---|---|
| `--events=` | the kinds to send; empty means every kernel kind but `clear`; package kinds only by name (`shop.order.paid`) or namespace (`shop.*`) |
| `--classes=`, `--siteaccess=`, subtrees | filters; an event without an object (`clear`, some package kinds) never passes a filter except `clear` itself |
| `--delivery=queue` | deliveries through the job queue (expqueue) instead of the cronjob's outbox |

## 2. The request

`POST`, `Content-Type: application/json`, with:

| Header | |
|---|---|
| `X-Exponential-Webhook` | the end point's name (`front`) |
| `X-Exponential-Event` | the kind |
| `X-Exponential-Event-Id` | the event's id, the same for every end point |
| `X-Exponential-Delivery` | the delivery's id, the same over every retry of it |
| `X-Exponential-Timestamp` | epoch seconds of this attempt |
| `X-Exponential-Signature` | `sha256=<hex>`, HMAC-SHA-256 of `<timestamp>.<body>` |

```json
{"data":{"contentEvent":{"id":"1761815702120381-5b0c2e7a","event":"publish","time":"2026-10-30T09:15:02.120Z","objectId":312,"remoteId":"8f2c","version":1,"classIdentifier":"ng_article","name":"Ten minutes of mobility","language":"eng-US","languages":["eng-US"],"nodeIds":[868],"mainNodeId":868,"parentNodeIds":[556],"oldParentNodeId":null,"newParentNodeId":null,"mutation":null}},"extensions":{"schema":"exp-graphql-webhook/1","webhook":"front","delivery":"1761815760004112-c41d9e02","attempt":1}}
```

## 3. Retries on the server's side

A 2xx answer delivers. Anything else (a status, a timeout, no answer) is retried after 30 s, doubling up to an hour,
at most 8 attempts; then the delivery is kept as failed (`./console exp:graphql:webhooks` lists them). Redirects are
not followed: point the URL at the final address.

## 4. Verify

`verifyWebhook()` checks the signature over the raw body in constant time and the timestamp against a 300 s window:

| Reason | Meaning |
|---|---|
| `missing` | no secret, timestamp or signature |
| `stale_timestamp` | the timestamp is not digits, or too far from now (clock skew, or a replay) |
| `bad_signature` | another secret, or the body changed |

Verify the **raw** body. Framework notes:

| Framework | Raw body |
|---|---|
| any Web `Request` (Next.js route handlers, Remix, Astro, SvelteKit, Hono, Workers, Deno, Bun) | `await request.text()`, or pass the Request to `createWebhookReceiver` |
| Express | `express.raw({ type: 'application/json' })` on that route, then `req.body` (a Buffer) |
| Fastify | `addContentTypeParser('application/json', { parseAs: 'buffer' }, ...)` for that route |
| Nuxt / Nitro | `toWebRequest(event)`, or `readRawBody(event)` |

`@exponentialcms/node` wires this up for Express, Fastify, Hono and NestJS.

## 5. The receiver

`createWebhookReceiver()` does steps 4 to 6 for a Web Request:

1. `405` unless `POST`;
2. reads at most `maxBodyBytes` (1 MiB), `413` beyond;
3. verifies; `401` with the reason;
4. parses; `400` if not JSON or no `data.contentEvent`;
5. `200 duplicate` for a delivery id seen in this process;
6. computes `tagsForEvent(event)` (`ez-all` when the event names nothing, none for `ping`), prefixes them, calls
   `invalidate(tags, event)`, then `onEvent(event, { name, tags, delivery })`;
7. remembers the delivery id and answers `204`.

If `invalidate` or `onEvent` throws, the receiver throws: your route answers 500 and the server retries later. The
delivery is not remembered, so the retry is processed.

## 6. De-duplicate

Delivery is at least once. The receiver remembers the last `rememberDeliveries` (1000) ids in memory, per process.
Across several instances or restarts, keep ids in shared storage if a duplicate would do harm:

```ts
import { createWebhookReceiver } from '@exponentialcms/client';

declare const redis: { set(key: string, value: string, options: { NX: true; EX: number }): Promise<string | null> };

const receive = createWebhookReceiver({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  rememberDeliveries: 0, // the shared store decides
  invalidate: async (tags, event) => {
    const first = await redis.set(`exp-delivery:${event.id}`, '1', { NX: true, EX: 86_400 });
    if (first === null) return; // already handled by another instance
    tags.forEach(revalidateTag);
  },
});
```

(This keys by the event id, which is the same for every end point and every retry.)

## 7. Event names

| Kind | `sdkEventName()` |
|---|---|
| `publish`, `update` | `content.published` |
| `move` | `node.moved` |
| `hide` / `reveal` | `node.hidden` / `node.revealed` |
| `trash`, `delete` | `node.deleted` |
| `clear` | `cache.cleared` |
| `mutation` | `content.mutated` |
| `ping` | `webhook.ping` |
| a package kind (`shop.order.paid`) | unchanged |

## Recipes

Purge a CDN by tag (Cloudflare):

```ts
import { createWebhookReceiver } from '@exponentialcms/client';

const purge = createWebhookReceiver({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: async (tags) => {
    const response = await fetch(`https://api.cloudflare.com/client/v4/zones/${process.env['CF_ZONE'] ?? ''}/purge_cache`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env['CF_TOKEN'] ?? ''}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tags }),
    });
    if (!response.ok) throw new Error(`purge failed: ${response.status}`); // the server retries the delivery
  },
});
```

Trigger a static rebuild only for published articles:

```ts
import { createWebhookReceiver } from '@exponentialcms/client';

const rebuild = createWebhookReceiver({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: async (_tags, event) => {
    if (event.classIdentifier === 'ng_article') await fetch(process.env['BUILD_HOOK_URL'] ?? 'https://build.invalid', { method: 'POST' });
  },
});
```
