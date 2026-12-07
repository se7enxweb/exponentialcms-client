# Installation

**What this is.** How to add `@exponentialcms/client` to a project with each package manager and runtime, and what
each runtime needs. **When to use it.** Setting up a project, or a runtime other than Node.js.

Quick example:

```bash
npm install @exponentialcms/client
```

## Package managers

| Tool | Command |
|---|---|
| npm | `npm install @exponentialcms/client` |
| pnpm | `pnpm add @exponentialcms/client` |
| Yarn | `yarn add @exponentialcms/client` |
| Bun | `bun add @exponentialcms/client` |
| Deno | `deno add npm:@exponentialcms/client`, or import `npm:@exponentialcms/client` directly |

The package has **no runtime dependencies**. Its development dependencies (TypeScript, ESLint) are not installed in
your project.

### Before the first npm release

Until version 1.0.0 is on the npm registry, install from the GitHub repository. The package builds itself on install
(`prepare` runs `npm run build`):

```bash
npm install github:se7enxweb/exponentialcms-client
pnpm add github:se7enxweb/exponentialcms-client
yarn add @exponentialcms/client@github:se7enxweb/exponentialcms-client
bun add github:se7enxweb/exponentialcms-client
```

Pin a commit for reproducible builds: `github:se7enxweb/exponentialcms-client#<commit>`.

## Runtimes

| Runtime | Version | Tested in CI | Notes |
|---|---|---|---|
| Node.js | 20, 22, 24 | yes, every push | global `fetch`, `FormData`, `Blob`, Web Crypto are built in |
| Bun | 1.x | yes, runtime cases (Bun 1.4) | uses only standard Web APIs, which Bun provides |
| Deno | 2.x | yes, runtime cases (Deno 2.9) | `import { createClient } from 'npm:@exponentialcms/client'` |
| Cloudflare Workers | current compatibility date | yes, runtime cases in workerd (Miniflare) | no Node API is used; see [rendering-ssr-ssg-edge.md](rendering-ssr-ssg-edge.md) |
| Vercel / Netlify edge functions, Deno Deploy | current | no | as Workers |
| Browsers | current Chrome, Edge, Firefox, Safari | no | needs CORS on the site; never ship a personal API key |
| React Native / Expo | current | no | uses the platform's `fetch`; pass `fetch` if you wrap it |

"No" means: the package uses only the standard APIs listed below, which these runtimes provide, but CI does not run
there. Report a problem on one of them as a bug.

The client needs `fetch`, `Headers`, `Response`, `AbortController`, `TextEncoder`/`TextDecoder` and
`crypto.subtle` (for webhook signatures only). On a runtime without a global `fetch`, pass one:

```ts
import { createClient, type FetchLike } from '@exponentialcms/client';

declare const platformFetch: FetchLike; // the fetch of your platform
const client = createClient({ url: 'https://www.example.com', fetch: platformFetch });
```

## Module formats

| Import | Resolves to |
|---|---|
| `import { createClient } from '@exponentialcms/client'` | `dist/esm/index.js` with `dist/esm/index.d.ts` |
| `const { createClient } = require('@exponentialcms/client')` | `dist/cjs/index.js` with `dist/cjs/index.d.ts` |

Both builds are the same code. The package is marked `sideEffects: false`, so bundlers drop what you do not import:
a page that only verifies webhooks does not carry the client.

## TypeScript settings

The types work with `moduleResolution` `node16`, `nodenext` or `bundler`. Recommended:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true
  }
}
```

`DOM` in `lib` gives the `Request`, `Response` and `Headers` types on Node too; on Node 20+ they exist at run time.

## Checking the installation

```bash
node --input-type=module -e "import('@exponentialcms/client').then(m => console.log(m.endpointOf('https://www.example.com')))"
# https://www.example.com/api/graphql
```

## Related packages

| Package | Adds |
|---|---|
| `@exponentialcms/datatypes` | the value types and string formats of every datatype |
| `@exponentialcms/codegen` | TypeScript types generated from the classes of a siteaccess |
| `@exponentialcms/query` | a typed query builder for `node`, `children`, `search` |
| `@exponentialcms/write` | typed mutations: create, update, publish, upload |
| `@exponentialcms/richtext` | rich text (`ezxmltext`) to HTML, Markdown and text, safely |
| `@exponentialcms/node` | Express, Fastify, Hono and NestJS integration |
| `@exponentialcms/edge` | Cloudflare Workers, edge functions, Deno Deploy with an edge cache |
