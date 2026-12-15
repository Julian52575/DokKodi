/**
 * Crops an image to its centered square and scales it to `size` pixels, so a profile picture
 * weighs a few kB whatever was dropped. Needs a real browser (image decoding, canvas).
 */
export function cropToSquare(src: string, size = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      if (!side) return reject(new Error("empty image"));
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(src);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      // WebP keeps transparency; a webview without a WebP encoder falls back to PNG.
      resolve(canvas.toDataURL("image/webp", 0.9));
    };
    img.onerror = () => reject(new Error("cannot decode image"));
    img.src = src;
  });
}
