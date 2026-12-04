/**
 * A framework-neutral receiver of Exponential's webhooks (a Web Request in, an outcome out): it checks the signature
 * and the timestamp, drops a delivery it has seen (delivery is at least once), and hands the cache tags of the event
 * to your cache. Next.js, Nuxt (Nitro), Astro, Remix, Hono and Cloudflare Workers all give a route a Web Request.
 */

import { tagsForEvent } from './cache-tags.js';
import { BodyTooLargeError, readBodyLimited } from './web.js';
import { sdkEventName, verifyWebhook, type ContentEvent, type WebhookPayload } from './events.js';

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

export type WebhookOutcome =
  | { status: 204; tags: string[]; name: string }
  | { status: 200; duplicate: true }
  | { status: 400 | 401 | 405 | 413; reason: string };

/** The receiver: (request) => outcome. A failure of invalidate() is thrown, and the sender's retry is not a duplicate. */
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

/** The Response of an outcome. */
export function webhookResponse(outcome: WebhookOutcome): Response {
  if (outcome.status === 204) {
    return new Response(null, { status: 204 });
  }
  if (outcome.status === 200) {
    return new Response('duplicate', { status: 200 });
  }
  return new Response(outcome.reason, { status: outcome.status, headers: { 'Content-Type': 'text/plain' } });
}
