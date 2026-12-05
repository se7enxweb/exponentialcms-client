/**
 * The events of Exponential's event journal, as webhooks and subscriptions deliver them, the names this SDK gives
 * them, and the check of a webhook's signature (HMAC-SHA-256 over `<timestamp>.<body>`, with Web Crypto: Node 20+,
 * edge runtimes and browsers alike).
 */

/**
 * The kinds of Exponential's event journal, and `ping` (a webhook test). Packages add kinds with a dot
 * (`shop.order.paid`), which arrive as plain strings.
 *
 * @example
 * ```ts
 * import type { JournalEventKind } from '@exponentialcms/client';
 *
 * const purgeOn: JournalEventKind[] = ['publish', 'update', 'move', 'hide', 'reveal', 'trash', 'delete', 'clear'];
 * ```
 */
export type JournalEventKind = 'publish' | 'update' | 'trash' | 'delete' | 'move' | 'hide' | 'reveal' | 'mutation' | 'clear' | 'ping';

/**
 * The names this SDK gives the journal's kinds, as front ends think of them (see {@link sdkEventName}).
 *
 * @example
 * ```ts
 * import { sdkEventName, type SdkEventName } from '@exponentialcms/client';
 *
 * const name = sdkEventName('trash') as SdkEventName; // 'node.deleted'
 * if (name === 'node.deleted') console.log('remove it from the sitemap');
 * ```
 */
export type SdkEventName =
  | 'content.published'
  | 'node.moved'
  | 'node.hidden'
  | 'node.revealed'
  | 'node.deleted'
  | 'cache.cleared'
  | 'content.mutated'
  | 'webhook.ping';

const SDK_NAMES: Record<JournalEventKind, SdkEventName> = {
  publish: 'content.published',
  update: 'content.published',
  move: 'node.moved',
  hide: 'node.hidden',
  reveal: 'node.revealed',
  trash: 'node.deleted',
  delete: 'node.deleted',
  clear: 'cache.cleared',
  mutation: 'content.mutated',
  ping: 'webhook.ping',
};

/**
 * The SDK name of a journal kind (`publish` and `update` are `content.published`, `trash` and `delete` are
 * `node.deleted` ...), or the kind itself for a kind the SDK does not know (a package's `shop.order.paid`).
 *
 * @param kind - The `event` of a ContentEvent.
 *
 * @example
 * ```ts
 * import { sdkEventName } from '@exponentialcms/client';
 *
 * sdkEventName('update');           // 'content.published'
 * sdkEventName('move');             // 'node.moved'
 * sdkEventName('shop.order.paid');  // 'shop.order.paid'
 * ```
 */
export function sdkEventName(kind: string): SdkEventName | string {
  return Object.prototype.hasOwnProperty.call(SDK_NAMES, kind) ? SDK_NAMES[kind as JournalEventKind] : kind;
}

/**
 * An event as `data.contentEvent` of a webhook and the `ContentEvent` of a subscription carry it. Which fields are
 * set depends on the kind: a `move` has `oldParentNodeId` and `newParentNodeId`, a `mutation` has `mutation`, a
 * package kind has `data`, a migration's change has `migration`.
 *
 * @example
 * ```ts
 * import type { ContentEvent } from '@exponentialcms/client';
 *
 * function describe(event: ContentEvent): string {
 *   return `${event.event} of ${event.classIdentifier ?? 'object'} ${event.objectId ?? '-'} at ${event.time}`;
 * }
 * ```
 */
export interface ContentEvent {
  id: string;
  event: string;
  time: string;
  objectId?: number | null;
  remoteId?: string | null;
  version?: number | null;
  classIdentifier?: string | null;
  name?: string | null;
  language?: string | null;
  languages?: string[] | null;
  nodeIds?: number[] | null;
  mainNodeId?: number | null;
  parentNodeIds?: number[] | null;
  oldParentNodeId?: number | null;
  newParentNodeId?: number | null;
  mutation?: string | null;
  migration?: string | null;
  /** A migration's summary: the objects it changed. */
  objectIds?: number[] | null;
  /** The cache tags the event may have made stale, as the server computes them (Exponential 6.0.15 and later). */
  purgeTags?: string[] | null;
  data?: Record<string, unknown> | null;
}

/**
 * The JSON body of a webhook request of an end point with `Payload=event`.
 *
 * @example
 * ```ts
 * import { verifyWebhook, type WebhookPayload } from '@exponentialcms/client';
 *
 * const body = await request.text();
 * const check = await verifyWebhook({
 *   secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? '',
 *   timestamp: request.headers.get('X-Exponential-Timestamp'),
 *   signature: request.headers.get('X-Exponential-Signature'),
 *   body,
 * });
 * if (check.ok) {
 *   const payload = JSON.parse(body) as WebhookPayload;
 *   console.log(payload.data.contentEvent.event, 'delivery', payload.extensions.delivery, 'attempt', payload.extensions.attempt);
 * }
 * ```
 */
export interface WebhookPayload {
  data: { contentEvent: ContentEvent };
  extensions: { schema: string; webhook: string; delivery: string; attempt: number; [key: string]: unknown };
}

/**
 * The result of {@link verifyWebhook}: `{ ok: true }`, or `{ ok: false, reason }` with `missing`,
 * `stale_timestamp` or `bad_signature`.
 *
 * @example
 * ```ts
 * import type { WebhookVerification } from '@exponentialcms/client';
 *
 * function status(check: WebhookVerification): number {
 *   return check.ok ? 204 : 401;
 * }
 * ```
 */
export type WebhookVerification = { ok: true } | { ok: false; reason: 'missing' | 'stale_timestamp' | 'bad_signature' };

/**
 * The input of {@link verifyWebhook}: the secret, the two headers, and the raw body exactly as received.
 *
 * @example
 * ```ts
 * import type { VerifyWebhookOptions } from '@exponentialcms/client';
 *
 * const options: VerifyWebhookOptions = {
 *   secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? '',
 *   timestamp: request.headers.get('X-Exponential-Timestamp'),
 *   signature: request.headers.get('X-Exponential-Signature'),
 *   body: new Uint8Array(await request.arrayBuffer()),
 *   toleranceSeconds: 300,
 * };
 * ```
 */
export interface VerifyWebhookOptions {
  /** The end point's signing secret. */
  secret: string;
  /** The header X-Exponential-Timestamp (epoch seconds). */
  timestamp: string | null | undefined;
  /** The header X-Exponential-Signature (`sha256=<hex>`). */
  signature: string | null | undefined;
  /** The raw body, exactly as received (not parsed and serialised again). */
  body: string | Uint8Array;
  /** Seconds a timestamp may be away from now (default 300, as the server documents). */
  toleranceSeconds?: number;
  /** Now in milliseconds (tests). */
  now?: number;
}

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(a.length + b.length));
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/**
 * The signature header value for a timestamp and a body: `sha256=<hex>`, the HMAC-SHA-256 of `<timestamp>.<body>`
 * with the secret (Web Crypto). Use it to test a receiver, or to sign requests of your own in the same format.
 *
 * @param secret - The signing secret.
 * @param timestamp - Epoch seconds, as a string.
 * @param body - The exact body.
 *
 * @example
 * ```ts
 * import { signWebhook } from '@exponentialcms/client';
 *
 * const body = JSON.stringify({ data: { contentEvent: { id: 'e1', event: 'ping', time: new Date().toISOString() } } });
 * const timestamp = String(Math.floor(Date.now() / 1000));
 * const signature = await signWebhook('the-secret', timestamp, body); // 'sha256=...'
 * ```
 */
export async function signWebhook(secret: string, timestamp: string, body: string | Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const raw = typeof body === 'string' ? encoder.encode(body) : body;
  const mac = await crypto.subtle.sign('HMAC', key, concat(encoder.encode(`${timestamp}.`), raw));
  return `sha256=${toHex(mac)}`;
}

/**
 * Checks a webhook request: a timestamp at most `toleranceSeconds` (300) from now, and the HMAC-SHA-256 signature
 * over `<timestamp>.<body>`, compared in constant time. Refuse the request with 401 unless `ok`. Pass the raw body:
 * a body parsed and serialized again has other bytes and fails. After a rotation with a grace period the header holds
 * two signatures (`sha256=<new>, sha256=<old>`); either one matching the secret is enough.
 *
 * @param options - See {@link VerifyWebhookOptions}.
 *
 * @example
 * ```ts
 * import { verifyWebhook } from '@exponentialcms/client';
 *
 * const body = await request.text();
 * const check = await verifyWebhook({
 *   secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? '',
 *   timestamp: request.headers.get('X-Exponential-Timestamp'),
 *   signature: request.headers.get('X-Exponential-Signature'),
 *   body,
 * });
 * if (!check.ok) console.warn('refused:', check.reason);
 * ```
 */
export async function verifyWebhook(options: VerifyWebhookOptions): Promise<WebhookVerification> {
  const { secret, timestamp, signature, body } = options;
  if (!secret || !timestamp || !signature) {
    return { ok: false, reason: 'missing' };
  }
  if (!/^\d+$/.test(timestamp)) {
    return { ok: false, reason: 'stale_timestamp' };
  }
  const now = options.now ?? Date.now();
  const tolerance = options.toleranceSeconds ?? 300;
  if (Math.abs(now / 1000 - Number(timestamp)) > tolerance) {
    return { ok: false, reason: 'stale_timestamp' };
  }
  const expected = await signWebhook(secret, timestamp, body);
  // During the grace period of a secret rotation the header carries two signatures, comma separated (the new
  // secret's first): the request is valid when one of them matches this receiver's secret.
  let match = false;
  for (const given of signature.split(',')) {
    if (constantTimeEqual(expected, given.trim().toLowerCase())) {
      match = true;
    }
  }
  return match ? { ok: true } : { ok: false, reason: 'bad_signature' };
}
