# Persisted queries (deep dive)

**What this is.** Storing queries on the server and calling them by name or hash with `client.persisted()`: why, how
to store them, how they are cached, and how to lock a public siteaccess down to them. **When to use it.** Every public
page in production.

Quick example:

```ts
const result = await client.persisted<{ children: { nodes: { name: string; url: string | null }[] } }>('articles', { limit: 10 });
console.log(result.data.children.nodes, result.cacheState);
```

## Why

| | Ad-hoc query (`request`) | Persisted query (`persisted`) |
|---|---|---|
| sent as | the query text, `POST` | an id, `GET` by default |
| cached by the server | never | yes, per caller rights (about 1 ms on a hit) |
| cacheable by a proxy or browser | no | an anonymous `GET` may be (`public, max-age=0, must-revalidate`, `ETag`) |
| can a visitor change it | yes | no |
| allowed under `PersistedQueriesOnly` | no | yes |

## Storing queries

Keep each query in a `.graphql` file in your front end's repository. Check them, then store them:

```bash
./console exp:graphql:persist frontend/queries/            # checks every file against the schema, stores nothing
./console exp:graphql:persist frontend/queries/ --apply    # stores each under its SHA-256 and its file name
./console exp:graphql:persist menu.graphql --name=main-menu --apply
./console exp:graphql:persist --list
./console exp:graphql:persist --remove=main-menu --apply
```

A file that does not fit the schema stops the whole run: nothing is stored. An extension or deployment can ship
queries read-only in a directory of `PersistedQueryDirectoryList[]` (each `<name>.graphql` is the persisted query
`<name>`).

## Calling them

```ts
// by name, GET (the default): /api/graphql?id=articles&variables={"limit":10}
await client.persisted('articles', { limit: 10 });

// by SHA-256
await client.persisted('21f7a4e0c3d9b8a7f6e5d4c3b2a1908f7e6d5c4b3a291807f6e5d4c3b2a19081');

// POST: large variables, or variables that must not appear in access logs
await client.persisted('articles', { limit: 10 }, { method: 'POST' });

// a document with several operations
await client.persisted('page-bundle', { alias: 'about' }, { operationName: 'Page' });
```

`persisted()` returns a full `ClientResult`, like `execute()`. It is retried like a query unless you pass
`mutation: true`.

| `result.cacheState` | Meaning |
|---|---|
| `HIT` | answered from the server's response cache |
| `MISS` | computed now, and stored |
| `BYPASS` | not kept (an answer with errors, or one that names the signed-in user) |
| `undefined` | the header was missing (an ad-hoc query, or an old server) |

## How the server caches them

- An anonymous `GET` (or a `POST` whose JSON body names the id) is answered at the very start of the request, before
  the CMS boots, keyed by the raw request (scheme, host, address, `X-Siteaccess`, `Origin`).
- Signed-in requests are cached per **rights** (roles and limitation values), never across users with other rights.
- The whole cache expires on any publish, a class change, a change of the stored queries, and after
  `ResponseCacheTtl` (a day). You never purge it yourself.
- `If-None-Match` with the `ETag` gets `304 Not Modified`.

## Locking down a public siteaccess

```ini
# settings/siteaccess/site/graphql.ini.append.php
[GraphQLSettings]
PersistedQueriesOnly=anonymous
MutationsEnabled=disabled
```

Anonymous visitors can then run only your stored queries (`PERSISTED_QUERY_REQUIRED` otherwise). Signed-in requests
and the playground still run anything. `enabled` instead of `anonymous` applies it to every request.

## Errors

| Code | Cause |
|---|---|
| `PERSISTED_QUERY_NOT_FOUND` | no query with this id: not stored, or stored under another name |
| `PERSISTED_QUERY_NOT_SUPPORTED` | `PersistedQueries=disabled` |
| `PERSISTED_QUERY_REQUIRED` | an ad-hoc query where only persisted ones are accepted |

## In your build

Store the queries in the same deploy step that ships the front end that uses them, before the new front end goes
live, so no visitor asks for a query the server does not know yet. Keep old names working until every old front end
is gone (persisted queries are cheap to keep).
