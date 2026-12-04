import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="120" y1="80" x2="900" y2="980" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#0b3b36"/>
      <stop offset="0.55" stop-color="#0f766e"/>
      <stop offset="1" stop-color="#115e59"/>
    </linearGradient>
    <linearGradient id="gold" x1="640" y1="180" x2="880" y2="440" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fcd34d"/>
      <stop offset="1" stop-color="#d97706"/>
    </linearGradient>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="18" stdDeviation="24" flood-color="#042f2e" flood-opacity="0.35"/>
    </filter>
  </defs>
  <rect width="1024" height="1024" rx="224" fill="url(#bg)"/>
  <circle cx="780" cy="270" r="86" fill="url(#gold)" opacity="0.96"/>
  <circle cx="780" cy="270" r="150" fill="none" stroke="#fcd34d" stroke-opacity="0.28" stroke-width="12"/>
  <path d="M170 760 C 300 640, 420 880, 560 736 S 820 610, 900 700" fill="none" stroke="#99f6e4" stroke-opacity="0.22" stroke-width="16" stroke-linecap="round"/>
  <g filter="url(#shadow)">
    <rect x="170" y="330" width="196" height="132" rx="42" fill="#f8faf5"/>
    <rect x="402" y="330" width="196" height="132" rx="42" fill="#f8faf5" opacity="0.92"/>
    <rect x="634" y="330" width="196" height="132" rx="42" fill="#fcd34d"/>
    <rect x="170" y="500" width="196" height="132" rx="42" fill="#f8faf5" opacity="0.92"/>
    <rect x="402" y="500" width="196" height="132" rx="42" fill="#5eead4"/>
    <rect x="634" y="500" width="196" height="132" rx="42" fill="#f8faf5" opacity="0.92"/>
    <rect x="170" y="670" width="196" height="132" rx="42" fill="#fcd34d"/>
    <rect x="402" y="670" width="196" height="132" rx="42" fill="#f8faf5" opacity="0.92"/>
    <rect x="634" y="670" width="196" height="132" rx="42" fill="#f8faf5"/>
  </g>
</svg>`;

fs.mkdirSync('build', { recursive: true });
const png = await sharp(Buffer.from(svg)).resize(512, 512).png().toBuffer();
fs.writeFileSync(path.join('build', 'icon.png'), png);
const sizes = [16, 24, 32, 48, 64, 128, 256];
const layers = await Promise.all(
  sizes.map((size) => sharp(Buffer.from(svg)).resize(size, size).png().toBuffer())
);
const ico = await pngToIco(layers);
fs.writeFileSync(path.join('build', 'icon.ico'), ico);
console.log(`icon files written (ico: ${sizes.join(', ')}px)`);
