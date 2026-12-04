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
 * tagsForEvent(moved); // ['c312', 'l868', 'pl556', 'l556', 'pl557', 'l557']
 * ```
 */
export interface EventIds {
  objectId?: number | null;
  nodeIds?: number[] | null;
  mainNodeId?: number | null;
  parentNodeIds?: number[] | null;
  oldParentNodeId?: number | null;
  newParentNodeId?: number | null;
}

/**
 * The cache tags to purge for an event: `c<object>`, `l<node>` for its nodes, `pl<parent>` and `l<parent>` for its
 * parents (the old and the new one of a move). A `clear` event purges `ez-all`. An event with no ids gives `[]`.
 *
 * @param event - The event (its `event` kind and ids).
 *
 * @example
 * ```ts
 * import { tagsForEvent } from '@exponentialcms/client';
 *
 * tagsForEvent({ event: 'publish', objectId: 312, nodeIds: [868], parentNodeIds: [556] }); // ['c312', 'l868', 'pl556', 'l556']
 * tagsForEvent({ event: 'clear' });                                                        // ['ez-all']
 * for (const tag of tagsForEvent({ objectId: 5 })) revalidateTag(tag);
 * ```
 */
export function tagsForEvent(event: EventIds & { event?: string }): string[] {
  if (event.event === 'clear') {
    return ['ez-all'];
  }
  const tags = new Set<string>();
  if (typeof event.objectId === 'number' && event.objectId > 0) {
    tags.add(`c${event.objectId}`);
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
    }
  }
  return [...tags];
}
