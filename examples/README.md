# Examples

**What this is.** Runnable programs, one feature each, that cover every public export of `@exponentialcms/client`.
Each runs against the mock site in [`_mock/site.ts`](_mock/site.ts), asserts what it prints, and runs in CI.
**When to use it.** Copy the one closest to your need.

Quick example, run them all:

```bash
npm ci && npm run build && npm run examples
```

Run one by its number: `npm run examples -- 04`. Print their output: `EXAMPLES_QUIET=0 node build-examples/04-authentication/main.js`
after a run.

| # | Example | Shows |
|---|---|---|
| 01 | [quickstart](01-quickstart/) | `createClient`, `gql`, `request` |
| 02 | [result-metadata](02-result-metadata/) | `execute`, `ClientResult`: cache tags, schema hash, request id, rate limit |
| 03 | [siteaccess-language-headers](03-siteaccess-language-headers/) | `siteaccess`, `acceptLanguage`, `headers`, `with`, `endpoint`, the `language` argument |
| 04 | [authentication](04-authentication/) | `anonymous`, `apiKey`, `bearerToken` with refresh, a custom `AuthStrategy` |
| 05 | [errors](05-errors/) | every error class, `kind`, `codes`, `hasCode`, `allowPartial` |
| 06 | [retries-timeouts-abort](06-retries-timeouts-abort/) | `retry`, `timeoutMs`, `signal`, `parseRetryAfter`, `backoffDelay`, mutations not retried |
| 07 | [middleware](07-middleware/) | `onRequest`, `onResponse`, `onError` |
| 08 | [persisted-queries](08-persisted-queries/) | `persisted` as `GET` and `POST`, `cacheState` |
| 09 | [subscriptions](09-subscriptions/) | `subscribe`, resuming with `Last-Event-ID`, stopping, `readEventStream` |
| 10 | [file-uploads](10-file-uploads/) | files in variables, `isFile`, `extractFiles`, `multipartBody` |
| 11 | [webhook-signatures](11-webhook-signatures/) | `signWebhook`, `verifyWebhook` and every refusal |
| 12 | [webhook-receiver](12-webhook-receiver/) | `createWebhookReceiver`, `webhookResponse`, `tagsForEvent`, `sdkEventName` |
| 13 | [cdn-cache-tags](13-cdn-cache-tags/) | `parseCacheTags`, `cdnCacheTagHeaders`, `applyCacheTags`, `makePrivate`, overflow |
| 14 | [preview-routes](14-preview-routes/) | `createPreviewHandler`, `createPreviewExitHandler`, `previewTokenFromRequest`, `readCookie`, `safeRedirectPath` |
| 15 | [images](15-images/) | `imageAttributes`, `safeImageUrl` |
| 16 | [body-limit](16-body-limit/) | `readBodyLimited`, `BodyTooLargeError` |
| 17 | [tag-cache-revalidation](17-tag-cache-revalidation/) | the whole loop: cache by tags, purge by webhook |
| 18 | [documents-and-endpoints](18-documents-and-endpoints/) | `endpointOf`, `isMutationDocument`, `operationName`, `method`, `mutation`, per-request headers |

## Using an example against a real site

Every example creates its client with `fetch: site.fetch`. Remove that option and set `url` to your site (and `auth`
where the example signs in); the assertions then need adjusting to your content. Never point an example that writes
(10, uploads) at a production site.

## How they are checked

`npm run examples` compiles `examples/**/*.ts` with `tsconfig.examples.json` (strict, as the package) and runs each
`main.js` with Node; an example passes when it exits 0. The code blocks of these READMEs are type-checked by
`npm run docs:check`.
