/**
 * A reader of text/event-stream (Server-Sent Events, as the HTML standard defines the format), over the body of a
 * fetch answer, so a subscription can send headers (a key, a token) that EventSource cannot.
 */

/**
 * One event of a `text/event-stream`: its `event` name (`message` when the stream named none), its `data` lines
 * joined with newlines, and its `id`.
 *
 * @example
 * ```ts
 * import { readEventStream, type ServerSentEvent } from '@exponentialcms/client';
 *
 * const response = await fetch('https://www.example.com/events');
 * const seen: ServerSentEvent[] = [];
 * if (response.body) for await (const event of readEventStream(response.body)) seen.push(event);
 * ```
 */
export interface ServerSentEvent {
  event: string;
  data: string;
  id: string | undefined;
}

/**
 * Options of {@link ExponentialClient.subscribe}.
 *
 * @example
 * ```ts
 * const controller = new AbortController();
 * const events = client.subscribe('subscription { contentPublished { objectId } }', undefined, {
 *   signal: controller.signal, // stop it
 *   lastEventId: '4.182211',   // resume after this event (kept from an earlier run)
 *   reconnect: true,           // open the stream again when the server ends it (the default)
 * });
 * ```
 */
export interface SubscribeOptions {
  signal?: AbortSignal;
  /** Resume after this event id (header Last-Event-ID): the server sends what the journal still has. */
  lastEventId?: string;
  /** Open the stream again when the server ends it or the connection drops (default true). */
  reconnect?: boolean;
}

/**
 * One event of a subscription: its journal `id` (keep it to resume with `lastEventId`) and its `data`.
 *
 * @example
 * ```ts
 * import type { SubscriptionEvent } from '@exponentialcms/client';
 *
 * type Published = { contentPublished: { objectId: number } };
 * for await (const event of client.subscribe<Published>('subscription { contentPublished { objectId } }')) {
 *   const typed: SubscriptionEvent<Published> = event;
 *   console.log(typed.id, typed.data.contentPublished.objectId);
 * }
 * ```
 */
export interface SubscriptionEvent<TData> {
  /** The id of the event in the journal (resume with it as lastEventId). */
  id: string | undefined;
  data: TData;
}

/**
 * Splits a `text/event-stream` body into events (the format of the HTML standard): `event:`, `data:` (joined with
 * newlines), `id:`; comments are skipped; lines may end in CRLF, LF or CR, also when split between chunks. The body
 * is cancelled when the loop stops early or the signal aborts, so no connection stays open.
 *
 * @param body - The body of a fetch answer.
 * @param signal - Stops reading.
 *
 * @example
 * ```ts
 * import { readEventStream } from '@exponentialcms/client';
 *
 * const body = new Response('event: next\nid: 1\ndata: {"a":1}\n\n').body;
 * if (body) {
 *   for await (const event of readEventStream(body)) {
 *     console.log(event.event, event.id, JSON.parse(event.data));
 *   }
 * }
 * ```
 */
export async function* readEventStream(body: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<ServerSentEvent, void, undefined> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = '';
  let data: string[] = [];
  let id: string | undefined;
  let finished = false;
  // the last line ended in CR: a LF at the start of the next chunk belongs to it
  let pendingCr = false;
  const onAbort = (): void => {
    reader.cancel().catch(() => undefined);
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        finished = true;
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      if (pendingCr && buffer.startsWith('\n')) {
        buffer = buffer.slice(1);
      }
      pendingCr = false;
      let newline: number;
      while ((newline = buffer.search(/\r\n|\r|\n/)) >= 0) {
        if (buffer[newline] === '\r' && newline === buffer.length - 1) {
          pendingCr = true;
        }
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + (buffer.startsWith('\r\n', newline) ? 2 : 1));
        if (line === '') {
          if (data.length > 0 || event !== '') {
            // a chunk may hold several events (Bun delivers them together): none is yielded after the abort
            if (signal?.aborted) {
              return;
            }
            yield { event: event || 'message', data: data.join('\n'), id };
          }
          event = '';
          data = [];
          continue;
        }
        if (line.startsWith(':')) {
          continue;
        }
        const colon = line.indexOf(':');
        const field = colon < 0 ? line : line.slice(0, colon);
        let fieldValue = colon < 0 ? '' : line.slice(colon + 1);
        if (fieldValue.startsWith(' ')) {
          fieldValue = fieldValue.slice(1);
        }
        if (field === 'event') {
          event = fieldValue;
        } else if (field === 'data') {
          data.push(fieldValue);
        } else if (field === 'id' && !fieldValue.includes('\0')) {
          id = fieldValue;
        }
      }
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    if (!finished) {
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }
}
