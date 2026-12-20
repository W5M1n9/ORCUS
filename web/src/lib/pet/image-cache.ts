// Decoded spritesheets shared by every PetSprite on the page: the floating pet, the
// playground stage and the gallery cards all draw from the same HTMLImageElement.

const images = new Map<string, Promise<HTMLImageElement>>();

export function loadPetImage(src: string): Promise<HTMLImageElement> {
  let pending = images.get(src);
  if (!pending) {
    pending = new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      // decode() unpacks the sheet off the main thread, so a gallery opening does not
      // block on decoding a dozen large images one after the other.
      image.onload = () => {
        image
          .decode()
          .catch(() => undefined)
          .then(() => resolve(image));
      };
      image.onerror = () => reject(new Error(`Could not load ${src}`));
      image.src = src;
    });
    // A failed load must not stick: the next one to need the sheet gets a fresh attempt.
    pending.catch(() => images.delete(src));
    images.set(src, pending);
  }
  return pending;
}
