// <img> attributes from an Image field: the alias, a srcset of other aliases, and unsafe addresses refused.
import assert from 'node:assert/strict';
import { imageAttributes, safeImageUrl, type ImageValueLike } from '@exponentialcms/client';
import { show } from '../_mock/site.js';

// The fields of an ezimage field as a query asks for them:
//   image { alt variations(aliases: ["small", "medium", "large"]) { alias url width height } }
const image: ImageValueLike = {
  alt: 'The harbour at dawn',
  variations: [
    { alias: 'small', url: 'https://cms.example.com/var/site/storage/images/harbour-small.jpg', width: 300, height: 200 },
    { alias: 'medium', url: 'https://cms.example.com/var/site/storage/images/harbour-medium.jpg', width: 600, height: 400 },
    { alias: 'large', url: 'https://cms.example.com/var/site/storage/images/harbour-large.jpg', width: 1200, height: 800 },
  ],
};

const attrs = imageAttributes(image, 'medium', { srcSetAliases: ['small', 'medium', 'large'], sizes: '(min-width: 800px) 50vw, 100vw' });
show(attrs);
assert.equal(attrs?.src, 'https://cms.example.com/var/site/storage/images/harbour-medium.jpg');
assert.equal(attrs?.alt, 'The harbour at dawn');
assert.equal(attrs?.width, 600);
assert.equal(attrs?.srcset?.split(', ').length, 3);
assert.equal(attrs?.sizes, '(min-width: 800px) 50vw, 100vw');

// an alias that was not asked for, an unsafe address, a missing image: null (render nothing, or a placeholder)
assert.equal(imageAttributes(image, 'huge'), null);
assert.equal(imageAttributes({ variations: [{ alias: 'a', url: 'javascript:alert(1)', width: 1, height: 1 }] }, 'a'), null);
assert.equal(imageAttributes(null, 'medium'), null);
// a fallback alt for images without alternative text
assert.equal(imageAttributes({ alt: '', variations: image.variations ?? [] }, 'small', { alt: 'Photo' })?.alt, 'Photo');

assert.equal(safeImageUrl('/var/site/storage/images/a.jpg'), '/var/site/storage/images/a.jpg');
assert.equal(safeImageUrl(' JaVaScRiPt:alert(1)'), null);
assert.equal(safeImageUrl('data:image/svg+xml,<svg/>'), null);
assert.equal(safeImageUrl('//evil.example/a.jpg'), null);
