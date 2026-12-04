# 17: Tag cache and revalidation

**Shows:** the whole loop of a front end that caches: `execute()` and `ClientResult.cacheTags`,
`createWebhookReceiver()` purging by `tagsForEvent()`.

```bash
npm run build && npm run examples -- 17
```

1. Each answer names the tags of what it shows (`c312` the object, `l868` the location, `pl556` its parent ...).
2. The front end stores each answer under those tags.
3. Exponential writes every change to its event journal and sends a webhook.
4. The receiver turns the event into tags (`c312 l868 pl556 l556`) and purges only the entries that carry one of them.

Pages that do not show the changed content stay cached. See [docs/caching.md](../../docs/caching.md).
