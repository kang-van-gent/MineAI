/**
 * One-image import, done locally in the browser (spec §11.1): no external AI, no upload until the
 * owner saves. Decode → detect transparency → optional colour-key background removal (flood fill
 * from the border) → trim to visible pixels → suggest a foot pivot from the lowest visible rows.
 */
export interface Decoded {
  width: number;
  height: number;
  data: ImageData;
}

export const MAX_SIDE = 4096;
export const OUTPUT_MAX_SIDE = 1024;

export async function decodeImage(file: Blob): Promise<Decoded> {
  const bmp = await createImageBitmap(file);
  if (bmp.width > MAX_SIDE || bmp.height > MAX_SIDE) throw new Error(`image is larger than ${MAX_SIDE}px on a side`);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const g = c.getContext("2d")!;
  g.drawImage(bmp, 0, 0);
  bmp.close();
  return { width: c.width, height: c.height, data: g.getImageData(0, 0, c.width, c.height) };
}

/** Share of pixels that are not fully opaque. A real cut-out usually has lots. */
export function transparencyRatio(img: ImageData): number {
  let n = 0;
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i]! < 250) n++;
  return n / (img.width * img.height);
}

/**
 * Removes a roughly uniform background connected to the image border (colour distance ≤ tolerance
 * from the average border colour). Returns a copy; the original stays untouched for correction.
 */
export function removeBackground(img: ImageData, tolerance: number): ImageData {
  const { width: w, height: h } = img;
  const out = new ImageData(new Uint8ClampedArray(img.data), w, h);
  const d = out.data;
  let r = 0, g = 0, b = 0, n = 0;
  const sample = (x: number, y: number) => { const i = (y * w + x) * 4; r += d[i]!; g += d[i + 1]!; b += d[i + 2]!; n++; };
  for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 64))) { sample(x, 0); sample(x, h - 1); }
  for (let y = 0; y < h; y += Math.max(1, Math.floor(h / 64))) { sample(0, y); sample(w - 1, y); }
  r /= n; g /= n; b /= n;
  const tol2 = tolerance * tolerance;
  const close = (i: number) => { const dr = d[i]! - r, dg = d[i + 1]! - g, db = d[i + 2]! - b; return dr * dr + dg * dg + db * db <= tol2; };
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (x: number, y: number) => { const p = y * w + x; if (!seen[p]) { seen[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (stack.length) {
    const p = stack.pop()!;
    const i = p * 4;
    if (!close(i)) continue;
    d[i + 3] = 0;
    const x = p % w, y = (p / w) | 0;
    if (x > 0) push(x - 1, y);
    if (x < w - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < h - 1) push(x, y + 1);
  }
  return out;
}

export interface Trim {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Suggested feet pivot, normalised to the trimmed image (x: 0..1 left→right, y: 0 = bottom). */
  pivot: { x: number; y: number };
}

export function trimAndPivot(img: ImageData, alphaThreshold = 24): Trim | null {
  const { width: w, height: h, data: d } = img;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3]! > alphaThreshold) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  const tw = maxX - minX + 1, th = maxY - minY + 1;
  // Feet: mean x of visible pixels in the lowest 4% of rows.
  const band = Math.max(1, Math.round(th * 0.04));
  let sx = 0, sn = 0;
  for (let y = maxY - band + 1; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    if (d[(y * w + x) * 4 + 3]! > alphaThreshold) { sx += x; sn++; }
  }
  const px = sn ? (sx / sn - minX + 0.5) / tw : 0.5;
  return { x: minX, y: minY, w: tw, h: th, pivot: { x: Math.min(1, Math.max(0, px)), y: 0 } };
}

/** Crops, downsizes to ≤ OUTPUT_MAX_SIDE and encodes PNG (keeps alpha). */
export async function encodeTrimmed(img: ImageData, t: Trim): Promise<{ blob: Blob; width: number; height: number }> {
  const src = new OffscreenCanvas(img.width, img.height);
  src.getContext("2d")!.putImageData(img, 0, 0);
  const scale = Math.min(1, OUTPUT_MAX_SIDE / Math.max(t.w, t.h));
  const width = Math.max(1, Math.round(t.w * scale)), height = Math.max(1, Math.round(t.h * scale));
  const out = new OffscreenCanvas(width, height);
  const g = out.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(src, t.x, t.y, t.w, t.h, 0, 0, width, height);
  return { blob: await out.convertToBlob({ type: "image/png" }), width, height };
}

export function toDataUrlCanvas(img: ImageData): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  c.getContext("2d")!.putImageData(img, 0, 0);
  return c;
}
