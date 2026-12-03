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

export const CACHE_TAG_HEADER = 'X-Exponential-Cache-Tags';

const TAG = /^[a-z-]+\d*$/;

/** The tags of a header value (space- or comma-separated); anything that is not a tag is left out. */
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

/** The ids an event of the event journal carries (webhook payload `data.contentEvent`, a subscription's event). */
export interface EventIds {
  objectId?: number | null;
  nodeIds?: number[] | null;
  mainNodeId?: number | null;
  parentNodeIds?: number[] | null;
  oldParentNodeId?: number | null;
  newParentNodeId?: number | null;
}

/**
 * The tags to purge for an event: the object, its nodes and their parents (old and new parent of a move). A whole
 * cache clear (kind `clear`) purges `ez-all`.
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
