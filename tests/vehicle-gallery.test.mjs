import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendVehicleImages,
  moveVehicleImage,
  removeVehicleImage,
  replaceVehicleImage,
} from '../lib/vehicles/gallery.ts';
const photo = (n) =>
  `https://res.cloudinary.com/example/image/upload/vehicle-${n}.jpg`;
test('adding photos preserves gallery order, deduplicates and enforces capacity', () => {
  const original = [photo(1), photo(2)];
  assert.deepEqual(appendVehicleImages(original, [photo(2), photo(3)]), [
    photo(1),
    photo(2),
    photo(3),
  ]);
  assert.deepEqual(original, [photo(1), photo(2)]);
  assert.throws(() =>
    appendVehicleImages(
      Array.from({ length: 30 }, (_, i) => photo(i)),
      [photo(31)],
    ),
  );
  for (const url of [
    'javascript:alert(1)',
    'http://res.cloudinary.com/image.jpg',
    'https://res.cloudinary.com.evil.test/image.jpg',
  ])
    assert.throws(() => appendVehicleImages([], [url]));
});
test('removing any photo preserves the others and the next photo becomes cover', () => {
  const original = [photo(1), photo(2), photo(3)];
  assert.deepEqual(removeVehicleImage(original, 1), [photo(1), photo(3)]);
  assert.deepEqual(removeVehicleImage(original, 0), [photo(2), photo(3)]);
  assert.deepEqual(removeVehicleImage([photo(1)], 0), []);
  assert.equal(original.length, 3);
});
test('replacing one photo keeps its position and rejects duplicate or unsafe media', () => {
  const original = [photo(1), photo(2), photo(3)];
  assert.deepEqual(replaceVehicleImage(original, 1, photo(4)), [
    photo(1),
    photo(4),
    photo(3),
  ]);
  assert.throws(() => replaceVehicleImage(original, 1, photo(3)));
  assert.throws(() =>
    replaceVehicleImage(original, 1, 'data:image/png;base64,123'),
  );
  assert.equal(original[1], photo(2));
});
test('selecting a cover and moving photos preserves all assets without mutating the source', () => {
  const original = [photo(1), photo(2), photo(3)];
  assert.deepEqual(moveVehicleImage(original, 2, 0), [
    photo(3),
    photo(1),
    photo(2),
  ]);
  assert.deepEqual(moveVehicleImage(original, 0, 1), [
    photo(2),
    photo(1),
    photo(3),
  ]);
  assert.deepEqual(original, [photo(1), photo(2), photo(3)]);
  for (const index of [-1, 3, NaN])
    assert.throws(() => moveVehicleImage(original, 0, index));
});
