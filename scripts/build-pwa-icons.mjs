// Builds PWA icons from the white Floorguard mark on Floorguard darkest blue (brand guide: white logo on dark).
// Usage: node scripts/build-pwa-icons.mjs
import sharp from "sharp";
import { mkdirSync } from "node:fs";

const SRC = "public/brand/fgp-mark-white.png";
const BG = { r: 0x13, g: 0x1d, b: 0x37, alpha: 1 };
mkdirSync("public/icons", { recursive: true });

async function icon(size, padRatio, out) {
  const inner = Math.round(size * (1 - padRatio * 2));
  const mark = await sharp(SRC).resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: BG } })
    .composite([{ input: mark, gravity: "center" }])
    .png()
    .toFile(out);
  console.log("wrote", out);
}

await icon(192, 0.16, "public/icons/icon-192.png");
await icon(512, 0.16, "public/icons/icon-512.png");
await icon(512, 0.24, "public/icons/icon-maskable-512.png");
