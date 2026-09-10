import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = process.cwd();
const audiowide = fs.readFileSync(path.join(root, 'public/fonts/Audiowide-Regular.ttf')).toString('base64');
const gyeonggi = fs.readFileSync(path.join(root, 'public/fonts/GyeonggiTitle-Bold.ttf')).toString('base64');
const outputDir = path.join(root, 'public/og');
const outputPath = path.join(outputDir, 'fluction-share.png');

const particles = Array.from({ length: 420 }, (_, index) => {
  const progress = (index + 1) / 420;
  const angle = index * 2.399963229728653;
  const radius = 285 * Math.sqrt(progress);
  const wave = Math.sin(index * 0.73) * 22;
  const x = 600 + Math.cos(angle) * (radius + wave);
  const y = 310 + Math.sin(angle) * (radius * 0.72 + wave * 0.35);
  const size = 0.8 + (index % 7) * 0.24;
  const opacity = 0.2 + (index % 9) * 0.055;
  const color = index % 11 === 0 ? '#96ffd0' : index % 5 === 0 ? '#25e6c3' : '#00ff6a';
  return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${size.toFixed(1)}" fill="${color}" opacity="${opacity.toFixed(2)}"/>`;
}).join('');

const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <font-face font-family="Audiowide">
      <font-face-src><font-face-uri xlink:href="data:font/ttf;base64,${audiowide}" xmlns:xlink="http://www.w3.org/1999/xlink"/></font-face-src>
    </font-face>
    <font-face font-family="Gyeonggi">
      <font-face-src><font-face-uri xlink:href="data:font/ttf;base64,${gyeonggi}" xmlns:xlink="http://www.w3.org/1999/xlink"/></font-face-src>
    </font-face>
    <pattern id="grid" width="44" height="44" patternUnits="userSpaceOnUse">
      <path d="M44 0H0V44" fill="none" stroke="#7557ba" stroke-width="1" opacity="0.16"/>
    </pattern>
    <radialGradient id="orb" cx="50%" cy="48%" r="52%">
      <stop offset="0" stop-color="#00ff6a" stop-opacity="0.12"/>
      <stop offset="0.62" stop-color="#00d9a6" stop-opacity="0.055"/>
      <stop offset="1" stop-color="#00ff6a" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="edge" x1="0" x2="1">
      <stop offset="0" stop-color="#00ff6a"/>
      <stop offset="0.56" stop-color="#3ef0c7"/>
      <stop offset="1" stop-color="#9b7cff"/>
    </linearGradient>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="12" result="blur"/>
      <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <rect width="1200" height="630" fill="#02050d"/>
  <rect x="32" y="32" width="1136" height="566" fill="url(#grid)" stroke="#322654" stroke-width="1"/>
  <path d="M32 70V32H70M1130 32H1168V70M32 560V598H70M1130 598H1168V560" fill="none" stroke="#00ff6a" stroke-width="2" opacity="0.82"/>
  <ellipse cx="600" cy="310" rx="365" ry="270" fill="url(#orb)"/>
  <ellipse cx="600" cy="310" rx="292" ry="214" fill="none" stroke="#00ff6a" stroke-width="1" opacity="0.2"/>
  <g>${particles}</g>
  <rect x="210" y="218" width="780" height="192" fill="#02050d" opacity="0.74"/>
  <rect x="256" y="244" width="688" height="5" fill="url(#edge)" opacity="0.88"/>
  <text x="600" y="345" text-anchor="middle" fill="#f3f0ff" font-family="Audiowide, sans-serif" font-size="104" letter-spacing="8" filter="url(#glow)">FLUCTION</text>
  <text x="600" y="401" text-anchor="middle" fill="#e8e5f4" font-family="Gyeonggi, sans-serif" font-size="30" letter-spacing="1">상상이 흘러나오는 곳, 당신의 우주가 펼쳐집니다</text>
  <text x="72" y="92" fill="#82ffc1" font-family="Audiowide, sans-serif" font-size="15" letter-spacing="4">SYS // FLUCTION</text>
  <text x="1128" y="92" text-anchor="end" fill="#a992ec" font-family="Audiowide, sans-serif" font-size="15" letter-spacing="3">AI IMAGE GENERATION</text>
  <text x="600" y="554" text-anchor="middle" fill="#8f8aa3" font-family="Audiowide, sans-serif" font-size="15" letter-spacing="5">PRIVATE CLOUD GENERATIVE SYSTEM</text>
  <circle cx="574" cy="505" r="4" fill="#00ff6a"/><circle cx="600" cy="505" r="4" fill="#48edc3"/><circle cx="626" cy="505" r="4" fill="#9b7cff"/>
</svg>`;

fs.mkdirSync(outputDir, { recursive: true });
await sharp(Buffer.from(svg)).png({ compressionLevel: 9, adaptiveFiltering: true }).toFile(outputPath);
console.log(outputPath);
