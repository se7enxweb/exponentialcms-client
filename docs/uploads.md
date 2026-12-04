# File uploads (deep dive)

**What this is.** How files go to Exponential through the client: multipart requests, where files may appear in the
variables, what the server checks, and the helper functions. **When to use it.** `uploadImage`, or a file field of
`createContent` / `updateContent`.

Quick example:

```ts
const file = new File([await (await fetch('https://example.com/harbour.jpg')).arrayBuffer()], 'harbour.jpg', { type: 'image/jpeg' });
const answer = await client.request<{ uploadImage: { status: string; contentId: number } }>(
  'mutation ($parent: Int!, $file: Upload!) { uploadImage(parentId: $parent, file: $file, alt: "The harbour") { status contentId } }',
  { parent: 52, file },
);
```

## How it works

Before sending, the client walks the variables (`extractFiles`). If it finds any `Blob` (a `File` is a `Blob`), the
request goes out as `multipart/form-data` by the
[GraphQL multipart request specification](https://github.com/jaydenseric/graphql-multipart-request-spec):

| Part | Holds |
|---|---|
| `operations` | the JSON request, with every file replaced by `null` |
| `map` | `{"0": ["variables.file"], "1": ["variables.fields.2.upload"]}` |
| `0`, `1`, ... | the files, named by `File.name` or `upload-<n>` |

`fetch` sets the `Content-Type` with its boundary. Without files the request is plain JSON.

Files are found in nested arrays and plain objects. Instances of other classes (a `Date`, your own class) are left as
they are and keep their JSON form. Variables that refer to themselves throw `TypeError`.

## Where files go

| Mutation | Variable |
|---|---|
| `uploadImage(parentId, file: Upload!, name, alt, classIdentifier, fieldIdentifier, nameIdentifier, language, publish)` | `file` |
| `createContent(..., fields: [FieldInput!]!)` | `fields[n].upload` of an `ezimage`, `ezbinaryfile` or `ezmedia` field |
| `updateContent(..., fields: [...])` | as above |

```ts
await client.request(
  'mutation ($fields: [FieldInput!]!) { createContent(parentId: 52, classIdentifier: "file", fields: $fields) { status contentId } }',
  { fields: [{ identifier: 'name', value: 'Price list' }, { identifier: 'file', upload: new File(['...'], 'prices.pdf', { type: 'application/pdf' }) }] },
);
```

## What the server checks

- `MaxUploadSize` (32 MiB by default); PHP's `upload_max_filesize` and `post_max_size` may stop a request earlier.
- A file PHP did not receive whole is refused.
- Every check of `UploadCheckList[]` (a virus scanner, a type filter); a check that is configured but missing refuses
  every file.
- The stored name keeps only letters, digits, `-`, `_` and `.`.
- The scalar `Upload` accepts only a file part; a string (a path, a URL) is refused. For imports from a URL, the
  server's `uploadFromUrl` mutation fetches allowed `https` hosts itself.

## Rules on the client side

- Uploads are mutations: they need a key with `graphql:write` (or a token of a user who may create content) and are
  never retried by default (a retry could create the image twice).
- Raise `timeoutMs` for large files on slow links; the timeout covers sending the body.
- In Node 20+, `File` and `Blob` are global. Read a file from disk with `fs.openAsBlob(path)` (Node 20+) or
  `new Blob([await readFile(path)])`.

```ts
import { openAsBlob } from 'node:fs';

const pdf = await openAsBlob('./prices.pdf', { type: 'application/pdf' });
```

## The helpers

| Export | Use |
|---|---|
| `isFile(value)` | whether a value would be sent as a file |
| `extractFiles(variables, path?)` | `{ clone, files }`: the variables with files replaced by `null`, and the files by path |
| `multipartBody(body, files)` | the `FormData` of a request |

They are exported for code that builds requests itself (a proxy, a queue worker).

For typed field inputs and value formats, see `@exponentialcms/write` and `@exponentialcms/datatypes`.
