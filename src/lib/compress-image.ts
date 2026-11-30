/**
 * Shrinks a photo in the browser before it is uploaded: phone cameras produce
 * 4-12 MB images, but a receipt reads perfectly well at 1600px. Browser-only.
 */
export async function compressImage(
  file: File,
  maxSide = 1600,
  quality = 0.8,
  /** `image/webp` keeps transparency (PNG logos/cut-outs); JPEG paints a white background. */
  outputType: "image/jpeg" | "image/webp" = "image/jpeg"
): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("The file could not be read as an image."));
      image.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot process images.");
    // JPEG has no transparency; paint white so a PNG's clear areas stay legible.
    if (outputType === "image/jpeg") {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL(outputType, quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}
