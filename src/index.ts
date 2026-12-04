/**
 * @exponentialcms/client: the typed, dependency-free client for the GraphQL API of Exponential.
 *
 *   import { createClient, apiKey, gql } from '@exponentialcms/client';
 *   const client = createClient({ url: 'https://www.example.com', siteaccess: 'site' });
 *   const data = await client.request(gql`{ node(urlAlias: "about") { name } }`);
 */

export { createClient, ExponentialClient, gql, endpointOf, isMutationDocument } from './client.js';
export type {
  ClientOptions,
  ClientResult,
  FetchLike,
  Middleware,
  RateLimitInfo,
  RequestContext,
  RequestOptions,
  ResponseContext,
  TypedDocument,
} from './client.js';
export { anonymous, apiKey, bearerToken } from './auth.js';
export type { AuthStrategy } from './auth.js';
export {
  ExponentialAbortError,
  ExponentialError,
  ExponentialGraphQLError,
  ExponentialHttpError,
  ExponentialInvalidResponseError,
  ExponentialNetworkError,
  ExponentialRateLimitError,
  ExponentialShieldChallengeError,
  ExponentialTimeoutError,
} from './errors.js';
export type { ExponentialErrorKind, GraphQLErrorEntry } from './errors.js';
export { backoffDelay, parseRetryAfter } from './retry.js';
export type { RetryOptions } from './retry.js';
export { CACHE_TAG_HEADER, parseCacheTags, tagsForEvent } from './cache-tags.js';
export type { EventIds } from './cache-tags.js';
export { sdkEventName, signWebhook, verifyWebhook } from './events.js';
export type { ContentEvent, JournalEventKind, SdkEventName, VerifyWebhookOptions, WebhookPayload, WebhookVerification } from './events.js';
export { readEventStream } from './sse.js';
export type { ServerSentEvent, SubscribeOptions, SubscriptionEvent } from './sse.js';
export { extractFiles, isFile, multipartBody } from './uploads.js';
export { createWebhookReceiver, webhookResponse } from './receiver.js';
export type { WebhookOutcome, WebhookReceiverOptions } from './receiver.js';
export {
  CacheTagOverflowError,
  PREVIEW_COOKIE,
  cdnCacheTagHeaders,
  createPreviewExitHandler,
  createPreviewHandler,
  imageAttributes,
  previewTokenFromRequest,
  readCookie,
  safeImageUrl,
  safeRedirectPath,
} from './web.js';
export type { CdnName, ImageAttributes, ImageValueLike, PreviewHandlerOptions } from './web.js';
export {
  BodyTooLargeError,
  CDN_CACHE_CONTROL_HEADERS,
  CDN_TAG_HEADERS,
  applyCacheTags,
  isPrivateCacheControl,
  makePrivate,
  readBodyLimited,
} from './web.js';
export type { ApplyCacheTagsOptions } from './web.js';
