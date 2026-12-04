# 10: File uploads

**Shows:** a `File` (or any `Blob`) in the variables of a mutation, and the helpers `isFile()`, `extractFiles()` and
`multipartBody()`.

```bash
npm run build && npm run examples -- 10
```

- When the variables hold a `Blob` or a `File` anywhere (nested in arrays and plain objects too), the request goes out
  as `multipart/form-data` with the fields `operations`, `map` and the files, as the GraphQL multipart request
  specification defines. Without files it is plain JSON.
- Exponential reads files for `uploadImage` and for file fields (`FieldInput.upload`) of `createContent` and
  `updateContent`. The `Upload` scalar accepts only a file, never a string or a path.
- The server checks size (`MaxUploadSize`, 32 MiB by default) and every check of `UploadCheckList[]` (a virus
  scanner, for example) before it stores the file.
- Uploads are mutations: they need `graphql:write` and are never retried by default.

For a typed writer with field formats, see `@exponentialcms/write`.
