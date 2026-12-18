export const VEHICLE_IMAGE_LIMIT = 30;
function position(images: string[], index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= images.length)
    throw Error('Choose an existing photo.');
}
function imageUrl(url: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw Error('Use an uploaded vehicle photo.');
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com')
    throw Error('Use an uploaded vehicle photo.');
  return url;
}
export function appendVehicleImages(images: string[], urls: string[]) {
  const next = [...new Set([...images, ...urls.map(imageUrl)])];
  if (next.length > VEHICLE_IMAGE_LIMIT)
    throw Error(
      'A vehicle can have up to 30 photos. Remove a photo before adding another.',
    );
  return next;
}
export function removeVehicleImage(images: string[], index: number) {
  position(images, index);
  return images.filter((_, i) => i !== index);
}
export function replaceVehicleImage(
  images: string[],
  index: number,
  url: string,
) {
  position(images, index);
  imageUrl(url);
  if (images.some((image, i) => i !== index && image === url))
    throw Error('This photo is already in the gallery.');
  return images.map((image, i) => (i === index ? url : image));
}
export function moveVehicleImage(images: string[], from: number, to: number) {
  position(images, from);
  position(images, to);
  const next = [...images];
  const [image] = next.splice(from, 1);
  next.splice(to, 0, image);
  return next;
}
