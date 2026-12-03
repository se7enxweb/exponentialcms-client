/**
 * A reader of text/event-stream (Server-Sent Events, as the HTML standard defines the format), over the body of a
 * fetch answer, so a subscription can send headers (a key, a token) that EventSource cannot.
 */

export interface ServerSentEvent {
  event: string;
  data: string;
  id: string | undefined;
}

export interface SubscribeOptions {
  signal?: AbortSignal;
  /** Resume after this event id (header Last-Event-ID): the server sends what the journal still has. */
  lastEventId?: string;
  /** Open the stream again when the server ends it or the connection drops (default true). */
  reconnect?: boolean;
}

export interface SubscriptionEvent<TData> {
  /** The id of the event in the journal (resume with it as lastEventId). */
  id: string | undefined;
  data: TData;
}

/**
 * Splits a stream into events: `event:`, `data:` (joined with newlines), `id:`; comments (`:`) are skipped. Lines end
 * in CRLF, LF or CR, also when a CRLF is split between two chunks. The body is cancelled when the reader stops early
 * (the consumer left the loop, or the signal aborted), so no connection stays open.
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
