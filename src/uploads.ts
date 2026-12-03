/**
 * Files in the variables of a mutation (a Blob or a File where the schema has Upload): the request goes out as
 * multipart/form-data by the GraphQL multipart request specification (operations, map, the files), which
 * Exponential reads for uploadImage and for file fields (FieldInput.upload).
 */

export function isFile(value: unknown): value is Blob {
  return typeof Blob !== 'undefined' && value instanceof Blob;
}

/** The variables with every file replaced by null, and the files by their path (variables.f, variables.fields.0.upload). */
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

/** The multipart body of a request with files. */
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
