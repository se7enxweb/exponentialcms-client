/**
 * Cache tags: every answer of a query names the purge tags of what it shows (header X-Exponential-Cache-Tags), in
 * the names of Exponential's HTTP cache:
 *
 *   ez-all          every answer
 *   c<object>       a content object          ct<class>    its class        s<section>   its section
 *   l<node>         a location                pl<node>     its parent, or the parent of a list
 *   p<node>         a node of the path (the subtree)                        dq           a search
 *
 * Tag your own cache with them, and purge by tagsForEvent() when an event arrives.
 */

/**
 * The name of the header that carries the cache tags of an answer: `X-Exponential-Cache-Tags`.
 *
 * @example
 * ```ts
 * import { CACHE_TAG_HEADER, parseCacheTags } from '@exponentialcms/client';
 *
 * const response = await fetch('https://www.example.com/api/graphql?id=articles');
 * const tags = parseCacheTags(response.headers.get(CACHE_TAG_HEADER));
 * ```
 */
export const CACHE_TAG_HEADER = 'X-Exponential-Cache-Tags';

const TAG = /^[a-z-]+\d*$/;

/**
 * The tags of a header value (separated by spaces or commas), without duplicates. Anything that is not a tag
 * (lower-case letters and dashes, then digits) is left out.
 *
 * @param value - The header value.
 *
 * @example
 * ```ts
 * import { parseCacheTags } from '@exponentialcms/client';
 *
 * parseCacheTags('ez-all c58 ct1 s1 l60 pl2 p2 p60'); // ['ez-all', 'c58', 'ct1', 's1', 'l60', 'pl2', 'p2', 'p60']
 * parseCacheTags('c1,c1, <b>');                         // ['c1']
 * parseCacheTags(null);                                 // []
 * ```
 */
export function parseCacheTags(value: string | null | undefined): string[] {
  if (!value) {
    return [];
  }
  const seen = new Set<string>();
  for (const part of value.split(/[\s,]+/)) {
    if (part && TAG.test(part)) {
      seen.add(part);
    }
  }
  return [...seen];
}

/**
 * The ids an event of the event journal carries (webhook payload `data.contentEvent`, a subscription's
 * `ContentEvent`), as far as {@link tagsForEvent} reads them.
 *
 * @example
 * ```ts
 * import { tagsForEvent, type EventIds } from '@exponentialcms/client';
 *
 * const moved: EventIds = { objectId: 312, nodeIds: [868], oldParentNodeId: 556, newParentNodeId: 557 };
 * tagsForEvent(moved); // ['c312', 'l868', 'pl556', 'l556', 'p556', 'pl557', 'l557', 'p557']
 * ```
 */
export interface EventIds {
  objectId?: number | null;
  nodeIds?: number[] | null;
  mainNodeId?: number | null;
  parentNodeIds?: number[] | null;
  oldParentNodeId?: number | null;
  newParentNodeId?: number | null;
  /** A migration's summary: the objects it changed. */
  objectIds?: number[] | null;
  /** The paths of its locations (`/1/2/556/868/`), where known: each node of them gives `p<node>`. */
  pathStrings?: string[] | null;
  /** The tags the server computed for the event (webhook payloads and subscriptions carry them). */
  purgeTags?: string[] | null;
}

/** The kinds of the journal that change content: they may also have changed search answers (`dq`). */
const CONTENT_KINDS = new Set(['publish', 'update', 'trash', 'delete', 'move', 'hide', 'reveal', 'mutation']);

/**
 * The cache tags to purge for an event: the server's own `purgeTags` when the event carries them, and from the ids:
 * `c<object>` (every answer that showed it, lists included), `l<node>` for its nodes, `pl<parent>`, `l<parent>` and
 * `p<parent>` for its parents (the old and the new one of a move), `p<node>` for every node of its paths when known
 * (lists deeper than the children name the ancestor they list below), and `dq` (search answers) for every kind that
 * changes content. A `clear` event purges `ez-all`; a `ping` nothing. An event with no ids gives what its kind gives.
 *
 * @param event - The event (its `event` kind and ids).
 *
 * @example
 * ```ts
 * import { tagsForEvent } from '@exponentialcms/client';
 *
 * tagsForEvent({ event: 'publish', objectId: 312, nodeIds: [868], parentNodeIds: [556] }); // ['c312', 'l868', 'pl556', 'l556', 'p556', 'dq']
 * tagsForEvent({ event: 'clear' });                                                        // ['ez-all']
 * for (const tag of tagsForEvent({ event: 'update', objectId: 5 })) revalidateTag(tag);
 * ```
 */
export function tagsForEvent(event: EventIds & { event?: string }): string[] {
  if (event.event === 'clear') {
    return ['ez-all'];
  }
  if (event.event === 'ping') {
    return [];
  }
  const tags = new Set<string>();
  for (const tag of event.purgeTags ?? []) {
    if (typeof tag === 'string' && TAG.test(tag)) {
      tags.add(tag);
    }
  }
  for (const id of [...(typeof event.objectId === 'number' ? [event.objectId] : []), ...(event.objectIds ?? [])]) {
    if (id > 0) {
      tags.add(`c${id}`);
    }
  }
  const nodes = [...(event.nodeIds ?? []), ...(typeof event.mainNodeId === 'number' ? [event.mainNodeId] : [])];
  for (const node of nodes) {
    if (node > 0) {
      tags.add(`l${node}`);
    }
  }
  const parents = [
    ...(event.parentNodeIds ?? []),
    ...(typeof event.oldParentNodeId === 'number' ? [event.oldParentNodeId] : []),
    ...(typeof event.newParentNodeId === 'number' ? [event.newParentNodeId] : []),
  ];
  for (const parent of parents) {
    if (parent > 0) {
      tags.add(`pl${parent}`);
      tags.add(`l${parent}`);
      tags.add(`p${parent}`);
    }
  }
  for (const path of event.pathStrings ?? []) {
    for (const part of String(path).split('/')) {
      if (/^\d+$/.test(part) && Number(part) > 1) {
        tags.add(`p${Number(part)}`);
      }
    }
  }
  if (event.event !== undefined && CONTENT_KINDS.has(event.event)) {
    tags.add('dq');
  }
  return [...tags];
}
