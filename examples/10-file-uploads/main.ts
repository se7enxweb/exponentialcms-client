// Files in the variables of a mutation go out as multipart/form-data (GraphQL multipart request specification).
import assert from 'node:assert/strict';
import { apiKey, createClient, extractFiles, gql, isFile, multipartBody } from '@exponentialcms/client';
import { mockSite, show } from '../_mock/site.js';

const site = mockSite({
  operations: {
    Upload: (request) => ({
      data: { uploadImage: { status: 'PUBLISHED', contentId: 59340, fileSize: request.files.get('variables.file')?.size ?? 0 } },
    }),
  },
});
const client = createClient({ url: 'https://demo.example.com', auth: apiKey('expk_1_secret'), fetch: site.fetch });

const UploadImage = gql<{ uploadImage: { status: string; contentId: number; fileSize: number } }, { parentId: number; file: Blob; alt: string }>`
  mutation Upload($parentId: Int!, $file: Upload!, $alt: String) {
    uploadImage(parentId: $parentId, file: $file, alt: $alt) { status contentId }
  }
`;
const image = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'harbour.png', { type: 'image/png' });
const answer = await client.request(UploadImage, { parentId: 52, file: image, alt: 'The harbour' });
show(answer.uploadImage);
assert.equal(answer.uploadImage.status, 'PUBLISHED');
assert.equal(answer.uploadImage.fileSize, 4);
assert.equal(site.requests[0]?.files.size, 1);

// The helpers the client uses, for a request you build yourself:
assert.equal(isFile(image), true);
assert.equal(isFile('harbour.png'), false);
const { clone, files } = extractFiles({ fields: [{ identifier: 'file', upload: image }] });
assert.deepEqual(clone, { fields: [{ identifier: 'file', upload: null }] });
assert.deepEqual([...files.keys()], ['variables.fields.0.upload']);
const form = multipartBody({ query: 'mutation ...', variables: clone }, files);
assert.equal(form.get('map'), '{"0":["variables.fields.0.upload"]}');
