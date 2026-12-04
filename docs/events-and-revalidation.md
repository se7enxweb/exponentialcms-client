# Events and revalidation (overview)

**What this is.** A one-page overview of how content changes reach a front end: the event journal, its kinds and the
SDK's names for them, and the two delivery paths. **When to use it.** To understand the moving parts before reading
the deep dives: [webhooks.md](webhooks.md), [subscriptions.md](subscriptions.md), [caching.md](caching.md).

Quick example, turning any event into the cache tags to purge:

```ts
import { sdkEventName, tagsForEvent } from '@exponentialcms/client';

const event = { id: 'e1', event: 'move', time: '2026-10-30T09:15:02Z', objectId: 312, nodeIds: [868], oldParentNodeId: 556, newParentNodeId: 557 };
sdkEventName(event.event); // 'node.moved'
tagsForEvent(event);       // ['c312', 'l868', 'pl556', 'l556', 'p556', 'pl557', 'l557', 'p557', 'dq']
```

## The flow

```text
editor publishes ──> kernel writes the event journal ──┬──> cronjob sends webhooks ──> your route ──> purge tags
                                                       └──> subscription streams ──> your process ──> react
```

Exponential writes every content change to its event journal (wherever it happened: the administration, a mutation,
a command, an import) and hands it to webhooks (signed `POST` requests with retries) and subscriptions (Server-Sent
Events).

## Names

| SDK name | Kinds of the journal | When |
|---|---|---|
| `content.published` | `publish`, `update` | the first or a later version of an object is published |
| `node.moved` | `move` | a location moves to another parent (`oldParentNodeId`, `newParentNodeId`) |
| `node.hidden` | `hide` | a location is hidden |
| `node.revealed` | `reveal` | a location is revealed |
| `node.deleted` | `trash`, `delete` | an object goes to the trash or is removed for good |
| `cache.cleared` | `clear` | the content caches were cleared as a whole |
| `content.mutated` | `mutation` | a GraphQL mutation succeeded |
| `webhook.ping` | `ping` | a webhook test |

Kinds of packages keep their own names (`newsletter.subscription.confirmed`); `sdkEventName(kind)` passes them through.

## Cache tags

Every answer of a query carries `X-Exponential-Cache-Tags` (`ez-all`, `c<object>`, `ct<class>`, `s<section>`,
`l<node>`, `pl<parent>`, `p<node of its path>`, `dq` for a search); `ClientResult.cacheTags` has them, parsed.
`tagsForEvent(event)` gives the tags to purge for an event. Full table: [caching.md](caching.md).

## Delivery paths compared

| | Webhooks | Subscriptions |
|---|---|---|
| Set up by | an administrator, on the server | the client, with a `subscription` |
| Reaches | a public URL | any process that can connect out |
| Guarantee | at least once, retried for hours | while connected; resumes with `Last-Event-ID` |
| Policies | none (all events of the end point's filter) | per event, as the subscriber |
| SDK | `verifyWebhook`, `createWebhookReceiver` | `client.subscribe()` |
