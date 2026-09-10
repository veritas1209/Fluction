import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const POINT_COUNT = 30_000;
const RADIUS = 250;
const BACKGROUND_COUNT = 9_000;
const FLARE_COUNT = 9_000;
const CONTINENT_COUNT = POINT_COUNT - BACKGROUND_COUNT - FLARE_COUNT;

let randomState = 0x6d2b79f5;
const random = () => {
  randomState = (randomState + 0x6d2b79f5) | 0;
  let value = randomState;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
};

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (t, a, b) => a + t * (b - a);
const grad = (hash, x, y, z) => {
  const h = hash & 15;
  const u = h < 8 ? x : y;
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
};

const noise3D = (inputX, inputY, inputZ) => {
  const floorX = Math.floor(inputX);
  const floorY = Math.floor(inputY);
  const floorZ = Math.floor(inputZ);
  const x = inputX - floorX;
  const y = inputY - floorY;
  const z = inputZ - floorZ;
  const X = floorX & 255;
  const Y = floorY & 255;
  const Z = floorZ & 255;
  const u = fade(x);
  const v = fade(y);
  const w = fade(z);
  const A = (X + Y + Z) % 256;
  const B = (A + 1) % 256;
  return lerp(w,
    lerp(v,
      lerp(u, grad(A, x, y, z), grad(B, x - 1, y, z)),
      lerp(u, grad(A + 1, x, y - 1, z), grad(B + 1, x - 1, y - 1, z))),
    lerp(v,
      lerp(u, grad(A + 1, x, y, z - 1), grad(B + 1, x - 1, y, z - 1)),
      lerp(u, grad(A + 2, x, y - 1, z - 1), grad(B + 2, x - 1, y - 1, z - 1))));
};

const randomUnitVector = () => {
  const theta = random() * Math.PI * 2;
  const phi = Math.acos(2 * random() - 1);
  return [
    Math.sin(phi) * Math.cos(theta),
    Math.sin(phi) * Math.sin(theta),
    Math.cos(phi),
  ];
};

const continentPoints = [];
let attempts = 0;
while (continentPoints.length < CONTINENT_COUNT && attempts < CONTINENT_COUNT * 12) {
  attempts += 1;
  const [x, y, z] = randomUnitVector();
  const noise = noise3D(x, y, z) + noise3D(x * 2, y * 2, z * 2) * 0.5;
  if (noise <= 0.2) continue;
  const density = Math.max(0, (noise - 0.2) / 0.1);
  if (random() >= density * 0.9 + 0.1) continue;
  const altitude = 0.98 + random() * 0.1;
  continentPoints.push([x * RADIUS * altitude, y * RADIUS * altitude, z * RADIUS * altitude]);
}

while (continentPoints.length < CONTINENT_COUNT) {
  const [x, y, z] = randomUnitVector();
  const altitude = 0.99 + random() * 0.05;
  continentPoints.push([x * RADIUS * altitude, y * RADIUS * altitude, z * RADIUS * altitude]);
}

const points = [...continentPoints];
for (let index = 0; index < FLARE_COUNT; index += 1) {
  const source = continentPoints[Math.floor(index / 6) % continentPoints.length];
  const lengthIndex = index % 6;
  const sourceLength = Math.hypot(source[0], source[1], source[2]) || RADIUS;
  const distance = 1.05 + lengthIndex * 0.022;
  const jitter = 0.985 + random() * 0.03;
  points.push([
    (source[0] / sourceLength) * RADIUS * distance * jitter,
    (source[1] / sourceLength) * RADIUS * distance * jitter,
    (source[2] / sourceLength) * RADIUS * distance * jitter,
  ]);
}

for (let index = 0; index < BACKGROUND_COUNT; index += 1) {
  const [x, y, z] = randomUnitVector();
  const altitude = 0.96 + random() * 0.08;
  points.push([x * RADIUS * altitude, y * RADIUS * altitude, z * RADIUS * altitude]);
}

for (let index = points.length - 1; index > 0; index -= 1) {
  const swapIndex = Math.floor(random() * (index + 1));
  [points[index], points[swapIndex]] = [points[swapIndex], points[index]];
}

const output = new Float32Array(POINT_COUNT * 3);
for (let index = 0; index < POINT_COUNT; index += 1) {
  output[index * 3] = points[index][0];
  output[index * 3 + 1] = points[index][1];
  output[index * 3 + 2] = points[index][2];
}

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const outputDirectory = path.resolve(scriptDirectory, '..', 'public', 'assets');
const outputPath = path.join(outputDirectory, 'fluction-sphere-points-v1.bin');
await mkdir(outputDirectory, { recursive: true });
await writeFile(outputPath, Buffer.from(output.buffer));

console.log(`Generated ${POINT_COUNT.toLocaleString()} points (${output.byteLength.toLocaleString()} bytes)`);
console.log(outputPath);
