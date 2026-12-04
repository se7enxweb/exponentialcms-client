# Maintainer guide

**What this is.** How `@exponentialcms/client` is built, tested, documented and released: architecture, the build,
CI, how to add a feature (an option, an error, a server header, an export), how to follow changes of the server's
schema, and the release checklist. **When to use it.** Before your first pull request, and before every release.

Quick example, the full local check that CI runs:

```bash
npm ci
npm run lint && npm run typecheck && npm test && npm run build && npm run docs:check && npm run examples && npm pack --dry-run
```

## Architecture

```text
src/
  index.ts       the public API: every export, nothing else
  client.ts      ExponentialClient: request/execute/persisted/subscribe, the send loop, reading answers
  auth.ts        AuthStrategy and anonymous/apiKey/bearerToken
  errors.ts      ExponentialError and its subclasses
  retry.ts       retry options, Retry-After parsing, backoff, sleep
  cache-tags.ts  tag parsing and tagsForEvent
  events.ts      journal kinds, SDK names, webhook signatures (Web Crypto)
  receiver.ts    createWebhookReceiver, webhookResponse
  sse.ts         the Server-Sent Events parser
  uploads.ts     multipart requests
  web.ts         preview routes, redirects, images, CDN headers, body limits
test/            unit tests (node:test), against fake fetch functions
contract/        contract tests against a real demo site
examples/        runnable examples; _mock/ is the mock site they share
scripts/         build, test, docs and examples tooling
docs/            these documents; api-reference.md is generated
```

Design rules:

- **No runtime dependencies.** Everything uses Web standards present in Node 20+, edge runtimes and browsers.
- **No global state.** A client holds its options; the only module state is the receiver's delivery memory, which
  lives in the closure of each receiver.
- **The server decides.** The client never second-guesses policies; it reports what the server said.
- **Safe defaults.** Mutations never retried, private answers never tagged, redirects never off-site.
- **Errors are typed.** Every failure of a request is an `ExponentialError` with a `kind`.

The send loop (`ExponentialClient.send`): build the context (headers from options, auth and request; middleware
`onRequest`) -> `once()` (timeout, fetch, read text, middleware `onResponse`, `read()` to a result or an error) -> on
failure, middleware `onError`, a single 401 refresh, then `retryWait()` decides: wait and loop, or throw.

## Build

| Script | Does |
|---|---|
| `npm run build` | cleans `dist/`, compiles ESM (`tsconfig.esm.json`) and CommonJS (`tsconfig.cjs.json`), marks `dist/cjs` as CommonJS |
| `npm run typecheck` | `tsc --noEmit` over `src`, `test`, `contract` |
| `npm run lint` | ESLint with typescript-eslint strict, over everything but build output |
| `npm test` | compiles `test/` to `build-test/` and runs it with `node --test` |
| `npm run test:contract` | the contract tests; needs `EXPONENTIAL_CONTRACT_URL` (and `_KEY`) |
| `npm run docs:api` | regenerates `docs/api-reference.md` from the TSDoc of `src/` |
| `npm run docs:check` | fails when `api-reference.md` is stale or an export lacks TSDoc or `@example`, then type-checks every code block of README, docs and example READMEs |
| `npm run examples` | compiles `examples/` and runs each `main.ts` against the mock |

`docs:check` and `examples` import the package by its own name, which Node and TypeScript resolve to `dist/`
through the `exports` map: run `npm run build` first.

On a shared host, run builds niced and one at a time: `nice -n 15 npm run build`.

## CI

`.github/workflows/ci.yml`:

| Job | When | Runs |
|---|---|---|
| `check` (Node 20, 22, 24) | every push to `main`, every pull request, weekly | lint, typecheck, test, build, docs:check, examples, pack --dry-run |
| `contract-demo` | push, weekly, manual without URL | starts a demo site in a container (`scripts/demo-site.sh`), runs `test:contract` |
| `contract` | manual with a URL | the contract tests against a test site you name (never production) |

A pull request is mergeable only when `check` is green on all three Node versions.

## Documentation rules

- Every export of `src/index.ts` has a TSDoc summary and at least one `@example` with a ` ```ts ` block. CI enforces
  it (`docs:check`).
- `docs/api-reference.md` is generated and checked in. Never edit it by hand; run `npm run docs:api`.
- Every code block in Markdown names its language. TypeScript blocks are compiled against the built package; they
  may use the ambient names of `scripts/doc-globals.d.ts` (`client`, `request`, `url`, `session`, `revalidateTag`). A
  block that must not compile is preceded by `<!-- doc-check: skip -->` (avoid it).
- Every page opens with **What this is / When to use it** and a quick example, then goes from simple to advanced.
- Use the terms of [glossary.md](glossary.md). Write "Exponential", never older product names.
- A new public feature gets: TSDoc with `@example`, a row in [configuration.md](configuration.md) if it is an option,
  a section in the matching guide, an example in `examples/` (with a README and assertions), and a `CHANGELOG.md` line.

## Adding things

### An option of the client

1. Add it to `ClientOptions` in `src/client.ts`, with a TSDoc comment that states the default.
2. Read it where it applies; keep the default behavior unchanged (a new option is a minor release).
3. Test it in `test/client.test.ts` with a fake fetch.
4. Document it in [configuration.md](configuration.md) (type, default, example) and in the guide it belongs to.

### A server header the client should read

1. Read it in `ExponentialClient.read()` into a new optional field of `ClientResult`.
2. Note in [exponential-background.md](exponential-background.md) and [server-setup.md](server-setup.md) that browsers
   need it in `ExposedHeaders[]`.
3. Add it to the mock site of the examples so examples can show it.

### A new error case

1. Prefer an existing `kind`. A new `kind` value is a minor change but breaks exhaustive `switch` statements in user
   code that use `never` checks: say so in the changelog.
2. Subclass `ExponentialError`, set `name`, export it from `index.ts`, document it in
   [errors-and-retries.md](errors-and-retries.md) (both tables), and decide whether `retryWait()` retries it.

### A server error code

Codes are strings; the client needs no change. Add the code to the table in [errors-and-retries.md](errors-and-retries.md)
and [exponential-background.md](exponential-background.md#error-codes).

### A new datatype or field of the server

The client is schema-agnostic: it sends any query and returns any data. A new datatype needs **no** change here. Its
value type and string format belong in `@exponentialcms/datatypes`, its generated type in `@exponentialcms/codegen`.
Update the datatype table of [exponential-background.md](exponential-background.md#datatypes-and-their-graphql-types)
(it is shared: update it in every `@exponentialcms/*` package).

### A new event kind of the journal

1. Add it to `JournalEventKind` and to `SDK_NAMES` in `src/events.ts` (with its SDK name).
2. Decide in `tagsForEvent()` which tags it purges.
3. Update the tables in [events-and-revalidation.md](events-and-revalidation.md), [webhooks.md](webhooks.md) and
   [exponential-background.md](exponential-background.md#the-event-journal).

## Following the server's schema

The client has no generated code. When the server's GraphQL API changes:

1. Run the contract tests against a demo site of the new server version (CI does this weekly against the `edge`
   image).
2. Update the background page and the tables of codes, headers and limits from the server's
   `doc/eng-us/features/6.0/graphql.md`.
3. Regenerating types from a schema is the job of `@exponentialcms/codegen`.

## Release checklist

Releases are made by a maintainer, by hand. **A published version is permanent**: it can never be changed, replaced
or withdrawn, on npm or as a git tag. A mistake is fixed by the next version.

1. Decide the version by [upgrading.md](upgrading.md): patch, minor or major. Check what exists first:
   `git fetch --tags && git tag -l 'v*' --sort=version:refname | tail -5` and `npm view @exponentialcms/client versions`.
2. Update `version` in `package.json` and the `CHANGELOG.md` heading (with the date), in one commit.
3. On a clean checkout of that commit: `npm ci`, then the full check above; CI green on `main`.
4. `npm pack` and inspect the tarball: `dist/`, `src/`, `docs/`, `README.md`, `LICENSE`, `CHANGELOG.md`; no
   `build-*`, no secrets.
5. Tag the commit `v<version>`, push the tag, publish with the maintainers' npm credentials, and create the GitHub
   release with the changelog section.
6. Never move, delete or re-create a tag; never re-publish a version.
7. Update the dependent packages' ranges (`@exponentialcms/node`, `@exponentialcms/edge`, the framework packages) in
   their own releases.

## Security fixes

Fix in a branch that is not public, release a patch, then publish the advisory. Say in the release notes what was
wrong and which versions are affected.
