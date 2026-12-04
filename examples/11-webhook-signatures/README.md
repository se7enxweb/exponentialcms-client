# 11: Webhook signatures

**Shows:** `signWebhook()`, `verifyWebhook()`, `VerifyWebhookOptions`, `WebhookVerification`, `WebhookPayload`.

```bash
npm run build && npm run examples -- 11
```

| Result | Meaning | Answer the sender with |
|---|---|---|
| `{ ok: true }` | signature and timestamp are good | `2xx` once you have handled it |
| `{ ok: false, reason: 'missing' }` | no secret, timestamp or signature | `401` |
| `{ ok: false, reason: 'stale_timestamp' }` | the timestamp is not digits, or more than `toleranceSeconds` (300) away | `401` |
| `{ ok: false, reason: 'bad_signature' }` | the HMAC does not match: another secret, or the body changed | `401` |

Always verify over the **raw** body. A body that was parsed and serialized again has other bytes and fails. Most
frameworks give you the raw body (`await request.text()`, `express.raw()`); see
[docs/webhooks.md](../../docs/webhooks.md).
