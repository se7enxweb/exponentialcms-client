# Events and revalidation

Exponential writes every content change to its event journal and hands it to webhooks (signed POST requests with
retries) and subscriptions (Server-Sent Events). This SDK gives the kinds of the journal the names front ends use:

| SDK name | Kinds of the journal | When |
|---|---|---|
| `content.published` | `publish`, `update` | the first or a later version of an object is published |
| `node.moved` | `move` | a location moves to another parent (`oldParentNodeId`, `newParentNodeId`) |
| `node.hidden` | `hide` | a location is hidden |
| `node.revealed` | `reveal` | a location is revealed |
| `node.deleted` | `trash`, `delete` | an object goes to the trash or is removed for good |
| `cache.cleared` | `clear` | the caches were cleared as a whole (planned in the kernel: `add-graphql-event-feed-for-front-ends`) |
| `content.mutated` | `mutation` | a GraphQL mutation succeeded |
| `webhook.ping` | `ping` | a webhook test |

Kinds of packages keep their own names (`newsletter.subscription.confirmed`). `sdkEventName(kind)` maps them.

## Cache tags

Every answer of a query carries `X-Exponential-Cache-Tags` (kernel setting `graphql.ini [GraphQLSettings] CacheTags`,
on by default): `ez-all`, and for each content `c<object>`, `ct<class>`, `s<section>`, `l<node>`, `pl<parent>`,
`p<node of its path>`; a list adds `pl<parent>` (and `p<parent>` deeper than the children); a search adds `dq`.
`ClientResult.cacheTags` has them, parsed.

`tagsForEvent(event)` gives the tags to purge for an event: `c<objectId>`, `l<nodeId>` for its nodes, `pl` and `l`
of its parents (the old and the new one of a move). A `clear` purges `ez-all`.

## Webhooks

Set one up on the server (`./console exp:graphql:webhooks --add=front --url=https://front.example.com/api/revalidate
--apply`, or Setup > GraphQL). The request carries `X-Exponential-Event`, `X-Exponential-Event-Id`,
`X-Exponential-Delivery`, `X-Exponential-Timestamp` and `X-Exponential-Signature: sha256=<hex>`. Verify with
`verifyWebhook()` against the raw body, and de-duplicate by `X-Exponential-Delivery`: delivery is at least once.

## Subscriptions

`client.subscribe()` speaks graphql-sse (distinct connections) to `/api/graphql/subscribe`. Anonymous subscriptions
are off by default on the server (`AnonymousSubscriptions`); sign in with a key or a token.
