/**
 * The events of Exponential's event journal, as webhooks and subscriptions deliver them, the names this SDK gives
 * them, and the check of a webhook's signature (HMAC-SHA-256 over `<timestamp>.<body>`, with Web Crypto: Node 20+,
 * edge runtimes and browsers alike).
 */

/** The kinds of the journal (and `ping`, a webhook test). Packages add namespaced kinds (`shop.order.paid`). */
export type JournalEventKind = 'publish' | 'update' | 'trash' | 'delete' | 'move' | 'hide' | 'reveal' | 'mutation' | 'clear' | 'ping';

/** The names of this SDK, as front ends think of them. */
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

/** The SDK name of a kind, or the kind itself for a package kind (`shop.order.paid`). */
export function sdkEventName(kind: string): SdkEventName | string {
  return Object.prototype.hasOwnProperty.call(SDK_NAMES, kind) ? SDK_NAMES[kind as JournalEventKind] : kind;
}

/** An event as `data.contentEvent` of a webhook and the `ContentEvent` of a subscription carry it. */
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
  data?: Record<string, unknown> | null;
}

/** The body of a webhook request (`Payload=event`). */
export interface WebhookPayload {
  data: { contentEvent: ContentEvent };
  extensions: { schema: string; webhook: string; delivery: string; attempt: number; [key: string]: unknown };
}

export type WebhookVerification = { ok: true } | { ok: false; reason: 'missing' | 'stale_timestamp' | 'bad_signature' };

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

/** The signature header value for a timestamp and a body: `sha256=<hex>`. */
export async function signWebhook(secret: string, timestamp: string, body: string | Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const raw = typeof body === 'string' ? encoder.encode(body) : body;
  const mac = await crypto.subtle.sign('HMAC', key, concat(encoder.encode(`${timestamp}.`), raw));
  return `sha256=${toHex(mac)}`;
}

/**
 * Checks a webhook request: a fresh timestamp and the HMAC-SHA-256 signature over `<timestamp>.<body>`, compared in
 * constant time. Refuse the request (401) unless `ok`.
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
  return constantTimeEqual(expected, signature.trim().toLowerCase()) ? { ok: true } : { ok: false, reason: 'bad_signature' };
}
