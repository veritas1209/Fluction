import sharp from 'sharp';
import { mkdir, stat } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const downloads = process.argv[2];
if (!downloads) throw new Error('Usage: node scripts/prepare-space-gallery.mjs <downloads-directory>');
const output = resolve(root, 'public/gallery');
const sources = [
  ['sunrise', resolve(output, '1.png')],
  ['black-hole', resolve(downloads, 'fluction-1788766577032.png')],
  ['dyson-sphere', resolve(downloads, 'fluction-1788766667691.png')],
  ['ringed-planet', resolve(downloads, 'fluction-1788766710315.png')],
  ['spiral-galaxy', resolve(downloads, 'fluction-1788766774598.png')],
  ['nebula', resolve(downloads, 'fluction-1788766822856.png')],
];
await mkdir(output, { recursive: true });
let originalTotal = 0, fullTotal = 0, thumbTotal = 0;
for (const [name, source] of sources) {
  const original = (await stat(source)).size;
  const metadata = await sharp(source).metadata();
  const full = await sharp(source).rotate().resize({ width: 1440, height: 1440, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85, effort: 6 }).toFile(resolve(output, name + '-v2.webp'));
  const thumb = await sharp(source).rotate().resize({ width: 720, height: 720, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80, effort: 6 }).toFile(resolve(output, name + '-thumb-v2.webp'));
  originalTotal += original; fullTotal += full.size; thumbTotal += thumb.size;
  console.log(JSON.stringify({ name, dimensions: [metadata.width, metadata.height], original, full: full.size, thumbnail: thumb.size }));
}
console.log(JSON.stringify({ originalTotal, fullTotal, thumbTotal }));

