/**
 * Files in the variables of a mutation (a Blob or a File where the schema has Upload): the request goes out as
 * multipart/form-data by the GraphQL multipart request specification (operations, map, the files), which
 * Exponential reads for uploadImage and for file fields (FieldInput.upload).
 */

/**
 * Whether a value is a file the client sends as a multipart part: any `Blob`, `File` included.
 *
 * @example
 * ```ts
 * import { isFile } from '@exponentialcms/client';
 *
 * isFile(new Blob(['x']));   // true
 * isFile('harbour.jpg');     // false: a path is never a file
 * ```
 */
export function isFile(value: unknown): value is Blob {
  return typeof Blob !== 'undefined' && value instanceof Blob;
}

/**
 * The variables with every file replaced by `null`, and the files by their path (`variables.file`,
 * `variables.fields.0.upload`). Only arrays and plain objects are walked; other objects keep their own JSON form.
 *
 * @param value - The variables.
 * @param path - The path prefix (default `variables`).
 * @throws TypeError when the variables refer to themselves.
 *
 * @example
 * ```ts
 * import { extractFiles } from '@exponentialcms/client';
 *
 * const image = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
 * const { clone, files } = extractFiles({ parentId: 52, fields: [{ identifier: 'image', upload: image }] });
 * // clone: { parentId: 52, fields: [{ identifier: 'image', upload: null }] }
 * // files: Map { 'variables.fields.0.upload' => image }
 * ```
 */
export function extractFiles(value: unknown, path = 'variables'): { clone: unknown; files: Map<string, Blob> } {
  const files = new Map<string, Blob>();
  const walk = (v: unknown, p: string, seen: Set<unknown>): unknown => {
    if (isFile(v)) {
      files.set(p, v);
      return null;
    }
    if (v === null || typeof v !== 'object') {
      return v;
    }
    // only arrays and plain objects are walked: a Date or another class keeps its own JSON form
    const proto = Object.getPrototypeOf(v) as unknown;
    if (!Array.isArray(v) && proto !== Object.prototype && proto !== null) {
      return v;
    }
    if (seen.has(v)) {
      throw new TypeError('The variables refer to themselves');
    }
    seen.add(v);
    const out: unknown = Array.isArray(v)
      ? v.map((item, i) => walk(item, `${p}.${i}`, seen))
      : Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, item]) => [k, walk(item, `${p}.${k}`, seen)]));
    seen.delete(v);
    return out;
  };
  return { clone: walk(value, path, new Set()), files };
}

/**
 * The `multipart/form-data` body of a request with files, by the GraphQL multipart request specification: the
 * fields `operations` (the JSON request), `map` (which part goes to which variable) and one part per file.
 *
 * @param body - The request (`query`, `variables` with files replaced by null, `operationName`).
 * @param files - The files by their path, as {@link extractFiles} returns them.
 *
 * @example
 * ```ts
 * import { extractFiles, multipartBody } from '@exponentialcms/client';
 *
 * const file = new File(['...'], 'harbour.jpg', { type: 'image/jpeg' });
 * const query = 'mutation ($f: Upload!) { uploadImage(parentId: 52, file: $f) { status } }';
 * const { clone, files } = extractFiles({ f: file });
 * const form = multipartBody({ query, variables: clone }, files);
 * await fetch('https://www.example.com/api/graphql', { method: 'POST', body: form });
 * ```
 */
export function multipartBody(body: Record<string, unknown>, files: Map<string, Blob>): FormData {
  const form = new FormData();
  form.append('operations', JSON.stringify(body));
  const map: Record<string, string[]> = {};
  let i = 0;
  for (const path of files.keys()) {
    map[String(i++)] = [path];
  }
  form.append('map', JSON.stringify(map));
  i = 0;
  for (const file of files.values()) {
    const name = typeof File !== 'undefined' && file instanceof File ? file.name : `upload-${i}`;
    form.append(String(i++), file, name);
  }
  return form;
}
