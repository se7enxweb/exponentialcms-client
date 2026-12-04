/**
 * A framework-neutral receiver of Exponential's webhooks (a Web Request in, an outcome out): it checks the signature
 * and the timestamp, drops a delivery it has seen (delivery is at least once), and hands the cache tags of the event
 * to your cache. Next.js, Nuxt (Nitro), Astro, Remix, Hono and Cloudflare Workers all give a route a Web Request.
 */

import { tagsForEvent } from './cache-tags.js';
import { BodyTooLargeError, readBodyLimited } from './web.js';
import { sdkEventName, verifyWebhook, type ContentEvent, type WebhookPayload } from './events.js';

/**
 * The options of {@link createWebhookReceiver}.
 *
 * @example
 * ```ts
 * import type { WebhookReceiverOptions } from '@exponentialcms/client';
 *
 * const options: WebhookReceiverOptions = {
 *   secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? '',
 *   invalidate: (tags) => tags.forEach(revalidateTag),
 *   tagPrefix: '',
 *   toleranceSeconds: 300,
 *   rememberDeliveries: 1000,
 *   maxBodyBytes: 1_048_576,
 *   onEvent: (event, info) => console.log(info.name, event.objectId, info.tags),
 * };
 * ```
 */
export interface WebhookReceiverOptions {
  /** The end point's signing secret. */
  secret: string;
  /** Drops the tags from your cache (all of them for one event, once). */
  invalidate: (tags: string[], event: ContentEvent) => void | Promise<void>;
  /** Prefixes every tag. */
  tagPrefix?: string;
  /** Called after the tags were dropped. */
  onEvent?: (event: ContentEvent, info: { name: string; tags: string[]; delivery: string | null }) => void | Promise<void>;
  /** Seconds a timestamp may be away from now (default 300). */
  toleranceSeconds?: number;
  /** Deliveries remembered to drop a repeated one (default 1000; 0: none). */
  rememberDeliveries?: number;
  /** The largest body read, in bytes (default 1 048 576); a larger one answers 413. */
  maxBodyBytes?: number;
}

/**
 * What the receiver decided: `204` (handled, with the tags and the SDK name), `200` (a duplicate delivery), or
 * `400`, `401`, `405`, `413` with a reason. {@link webhookResponse} turns it into a Response.
 *
 * @example
 * ```ts
 * import type { WebhookOutcome } from '@exponentialcms/client';
 *
 * function log(outcome: WebhookOutcome): void {
 *   if (outcome.status === 204) console.log('purged', outcome.tags);
 *   else if (outcome.status === 200) console.log('duplicate');
 *   else console.warn(outcome.status, outcome.reason);
 * }
 * ```
 */
export type WebhookOutcome =
  | { status: 204; tags: string[]; name: string }
  | { status: 200; duplicate: true }
  | { status: 400 | 401 | 405 | 413; reason: string };

/**
 * A framework-neutral receiver of Exponential's webhooks: a Web Request in, an outcome out. It reads the body (at most
 * `maxBodyBytes`), checks the signature over those exact bytes and the timestamp, parses the event, drops a delivery
 * it has already handled (delivery is at least once), and hands the event's cache tags to `invalidate`. A failure
 * of `invalidate()` is thrown: the route answers 500, Exponential retries, and the retry is processed (it was not
 * remembered).
 *
 * @param options - See {@link WebhookReceiverOptions}.
 * @throws TypeError when the secret is empty or `maxBodyBytes` is not a positive integer.
 *
 * @example
 * ```ts
 * import { createWebhookReceiver, webhookResponse } from '@exponentialcms/client';
 *
 * const receive = createWebhookReceiver({
 *   secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
 *   invalidate: (tags) => tags.forEach(revalidateTag),
 * });
 *
 * // app/api/revalidate/route.ts (Next.js), or any route that gets a Web Request
 * export async function POST(incoming: Request): Promise<Response> {
 *   return webhookResponse(await receive(incoming));
 * }
 * ```
 */
export function createWebhookReceiver(options: WebhookReceiverOptions): (request: Request) => Promise<WebhookOutcome> {
  if (!options.secret) {
    throw new TypeError('A webhook receiver needs the signing secret of the end point');
  }
  const remember = Math.max(0, options.rememberDeliveries ?? 1000);
  const maxBody = options.maxBodyBytes ?? 1_048_576;
  if (!Number.isInteger(maxBody) || maxBody < 1) {
    throw new TypeError('maxBodyBytes is a positive integer');
  }
  const seen = new Set<string>();
  const prefix = options.tagPrefix ?? '';
  return async (request) => {
    if (request.method !== 'POST') {
      return { status: 405, reason: 'POST only' };
    }
    // the signature covers the bytes as sent: verify over them, not over decoded text (a BOM or an invalid byte would change it)
    let body: Uint8Array;
    try {
      body = await readBodyLimited(request, maxBody);
    } catch (error) {
      if (error instanceof BodyTooLargeError) return { status: 413, reason: error.message };
      throw error;
    }
    const check = await verifyWebhook({
      secret: options.secret,
      timestamp: request.headers.get('X-Exponential-Timestamp'),
      signature: request.headers.get('X-Exponential-Signature'),
      body,
      ...(options.toleranceSeconds === undefined ? {} : { toleranceSeconds: options.toleranceSeconds }),
    });
    if (!check.ok) {
      return { status: 401, reason: check.reason };
    }
    let payload: WebhookPayload;
    try {
      payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) as WebhookPayload;
    } catch {
      return { status: 400, reason: 'not JSON' };
    }
    const event = payload?.data?.contentEvent;
    if (!event || typeof event.event !== 'string') {
      return { status: 400, reason: 'no event (Payload=event is needed)' };
    }
    const delivery = request.headers.get('X-Exponential-Delivery');
    if (delivery && remember > 0 && seen.has(delivery)) {
      return { status: 200, duplicate: true };
    }
    const name = sdkEventName(event.event);
    let ids = event.event === 'ping' ? [] : tagsForEvent(event);
    if (event.event !== 'ping' && ids.length === 0) {
      ids = ['ez-all'];
    }
    const tags = ids.map((tag) => prefix + tag);
    if (tags.length > 0) {
      await options.invalidate(tags, event);
    }
    await options.onEvent?.(event, { name, tags, delivery });
    if (delivery && remember > 0) {
      seen.add(delivery);
      if (seen.size > remember) {
        const oldest = seen.values().next().value;
        if (oldest !== undefined) {
          seen.delete(oldest);
        }
      }
    }
    return { status: 204, tags, name };
  };
}

/**
 * The Response of a {@link WebhookOutcome}: 204 without a body, 200 `duplicate`, or the status with the reason as
 * plain text.
 *
 * @example
 * ```ts
 * import { webhookResponse } from '@exponentialcms/client';
 *
 * webhookResponse({ status: 204, tags: ['c1'], name: 'content.published' }).status; // 204
 * webhookResponse({ status: 401, reason: 'bad_signature' }).status;                 // 401
 * ```
 */
export function webhookResponse(outcome: WebhookOutcome): Response {
  if (outcome.status === 204) {
    return new Response(null, { status: 204 });
  }
  if (outcome.status === 200) {
    return new Response('duplicate', { status: 200 });
  }
  return new Response(outcome.reason, { status: outcome.status, headers: { 'Content-Type': 'text/plain' } });
}
