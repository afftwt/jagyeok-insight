// 칼럼마다 카드 이미지를 자동으로 만듭니다 (build.mjs 가 칼럼을 만들 때 불러 씁니다).
//  - assets/og/<주소>-card.png : 카카오톡 채널 카드형 소식에 올리는 정사각형 이미지 (1080x1080, 1:1)
//  - assets/og/<주소>.png      : 링크 미리보기(OG)용 이미지 (1200x630)
// 제목·종목·작성자가 바뀐 칼럼만 다시 만들고(assets/og/manifest.json 에 기록), 나머지는 그대로 둡니다.
// 글꼴은 npm 의 pretendard 패키지 안 파일을 씁니다. 렌더러(@resvg/resvg-js)가 없으면 이미지는 건너뜁니다.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const VERSION = 6; // 디자인을 바꾸면 올려서 모든 이미지를 다시 만들게 합니다
const OUT = 'assets/og';
const FONT_DIR = 'node_modules/pretendard/dist/public/static/alternative';
const FONTS = ['Pretendard-ExtraBold.ttf', 'Pretendard-Bold.ttf', 'Pretendard-Medium.ttf'].map(f => path.join(FONT_DIR, f)).filter(f => fs.existsSync(f));

let Resvg = null;
try { ({ Resvg } = await import('@resvg/resvg-js')); } catch { /* 설치되지 않았으면 이미지 생성을 건너뜁니다 */ }
const READY = Boolean(Resvg) && FONTS.length > 0;
// PNG 를 128색으로 줄여 용량을 약 1/3 로 만듭니다 (저장소가 커지는 것을 막기 위해). 도구가 없으면 그대로 저장합니다.
let UPNG = null;
try { UPNG = (await import('upng-js')).default; } catch { /* 없으면 원본 PNG 를 씁니다 */ }
const shrink = png => {
  if (!UPNG) return png;
  try {
    const ab = png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength);
    const img = UPNG.decode(ab);
    return Buffer.from(UPNG.encode([UPNG.toRGBA8(img)[0]], img.width, img.height, 128));
  } catch { return png; }
};

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const b64 = (file, mime) => `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
const assets = {
  logo: () => b64('assets/brand/logo-white.png', 'image/png'),
  mark: () => b64('assets/brand/mark-192.png', 'image/png'),
};

// 글자 너비 추정 (한글은 1em, 숫자·영문은 더 좁게)
function charW(ch, size) {
  const c = ch.codePointAt(0);
  if (c >= 0xAC00 && c <= 0xD7A3 || c >= 0x3130 && c <= 0x318F || c >= 0x4E00 && c <= 0x9FFF) return size * 1.0;
  if (ch === ' ') return size * 0.32;
  if (c >= 48 && c <= 57) return size * 0.62;
  if (c >= 65 && c <= 90) return size * 0.7;
  if (c >= 97 && c <= 122) return size * 0.6;
  return size * 0.55;
}
const widthOf = (s, size) => [...s].reduce((a, ch) => a + charW(ch, size), 0);

// 단어 단위로 줄을 나누고, 한 단어가 너무 길면 글자 단위로 끊습니다
function wrap(text, size, maxW) {
  const lines = []; let cur = '';
  for (const word of String(text).split(/ +/)) {
    const trial = cur ? cur + ' ' + word : word;
    if (widthOf(trial, size) <= maxW) { cur = trial; continue; }
    if (cur) lines.push(cur);
    if (widthOf(word, size) <= maxW) { cur = word; continue; }
    cur = '';
    for (const ch of word) { if (widthOf(cur + ch, size) > maxW) { lines.push(cur); cur = ch; } else cur += ch; }
  }
  if (cur) lines.push(cur);
  return lines;
}
function fitTitle(title, sizes, maxW, maxLines) {
  for (const size of sizes) { const lines = wrap(title, size, maxW); if (lines.length <= maxLines) return { size, lines }; }
  const size = sizes[sizes.length - 1];
  const lines = wrap(title, size, maxW).slice(0, maxLines);
  lines[maxLines - 1] = lines[maxLines - 1].replace(/.{1,2}$/, '') + '…';
  return { size, lines };
}

const chipSvg = (tags, x, y, h, fs) => {
  let cx = x; let out = '';
  for (const t of tags) {
    const w = Math.round(widthOf(t, fs) + fs * 1.5);
    out += `<rect x="${cx}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="#ffffff" fill-opacity="0.14"/><text x="${cx + w / 2}" y="${y + h / 2 + fs * 0.35}" font-size="${fs}" font-weight="700" fill="#ffd0b3" text-anchor="middle">${esc(t)}</text>`;
    cx += w + fs * 0.5;
  }
  return out;
};

function svgFor(kind, d) {
  const card = kind === 'card';
  const W = card ? 1080 : 1200, H = card ? 1080 : 630;
  const pad = card ? 88 : 72;
  const titleMaxW = card ? W - pad * 2 : 700;
  const sizes = card ? [88, 80, 72, 64, 58] : [64, 58, 52, 46];
  const maxLines = card ? 5 : 4;
  const { size, lines } = fitTitle(d.title, sizes, titleMaxW, maxLines);
  const lh = Math.round(size * 1.3);
  const chipFs = card ? 34 : 26, chipH = card ? 66 : 50;
  const chipY = card ? 96 : 60;
  const tags = d.tags.length ? d.tags : ['자격 칼럼'];
  const accentY = chipY + chipH + (card ? 70 : 44);
  const titleY = accentY + (card ? 100 : 70);
  const bottomY = H - (card ? 150 : 108);
  const markSize = card ? 560 : 520;
  const markX = card ? W - markSize * 0.66 : W - markSize * 0.62;
  const markY = card ? -markSize * 0.22 : -markSize * 0.2;
  const logoW = card ? 330 : 280, logoH = Math.round(logoW * 205 / 700);
  const photoR = card ? 54 : 42;
  const rowY = bottomY + (card ? 28 : 20);
  const bottom = d.photo
    ? `<defs><clipPath id="ph"><circle cx="${pad + photoR}" cy="${rowY + photoR}" r="${photoR}"/></clipPath></defs>
       <circle cx="${pad + photoR}" cy="${rowY + photoR}" r="${photoR + 4}" fill="#ffffff"/>
       <image href="${d.photo}" x="${pad}" y="${rowY}" width="${photoR * 2}" height="${photoR * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#ph)"/>
       <text x="${pad + photoR * 2 + 26}" y="${rowY + photoR - 4}" font-size="${card ? 38 : 30}" font-weight="700" fill="#ffffff">${esc(d.mentorName)}</text>
       <text x="${pad + photoR * 2 + 26}" y="${rowY + photoR + (card ? 38 : 32)}" font-size="${card ? 28 : 22}" font-weight="500" fill="#c9d2e8">${esc(d.mentorRole)}</text>`
    : '';
  const logo = `<image href="${assets.logo()}" x="${W - pad - logoW}" y="${rowY + photoR - logoH / 2}" width="${logoW}" height="${logoH}"/>`;
  const leftLogo = d.photo ? '' : `<image href="${assets.logo()}" x="${pad}" y="${rowY + photoR - logoH / 2}" width="${logoW}" height="${logoH}"/>`;
  const titleSvg = lines.map((ln, i) => `<text x="${pad}" y="${titleY + i * lh}" font-size="${size}" font-weight="800" fill="#ffffff">${esc(ln)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1f3160"/><stop offset="0.55" stop-color="#14213d"/><stop offset="1" stop-color="#101a31"/></linearGradient>
<filter id="tint" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 0.949  0 0 0 0 0.42  0 0 0 0 0.114  0 0 0 1 0"/><feGaussianBlur stdDeviation="1.6"/></filter>
</defs>
<rect width="${W}" height="${H}" fill="#14213d"/>
<image href="${assets.mark()}" x="${markX}" y="${markY}" width="${markSize}" height="${markSize}" opacity="0.3" filter="url(#tint)"/>
${chipSvg(tags.slice(0, 3), pad, chipY, chipH, chipFs)}
<rect x="${pad}" y="${accentY}" width="${card ? 110 : 84}" height="${card ? 10 : 8}" rx="${card ? 5 : 4}" fill="#f26b1d"/>
${titleSvg}
<rect x="${pad}" y="${bottomY - (card ? 22 : 18)}" width="${W - pad * 2}" height="2" fill="#ffffff" fill-opacity="0.16"/>
${bottom}${d.photo ? logo : leftLogo}
</svg>`;
}

const hashOf = d => crypto.createHash('sha1').update(JSON.stringify([VERSION, d.title, d.tags, d.mentorName || '', d.photo ? 1 : 0])).digest('hex').slice(0, 8);

// 반환: { og, card, v } (사이트 안 경로와 버전) 또는 null (이미지를 만들 수 없을 때)
export function makeColumnImages({ slug, title, tags = [], mentor = null }) {
  if (!READY || !slug) return null;
  fs.mkdirSync(OUT, { recursive: true });
  const manifestPath = path.join(OUT, 'manifest.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
  const photoFile = mentor ? `assets/managers/${mentor.id}-160.png` : '';
  const d = { title, tags: tags.filter(Boolean).slice(0, 3), photo: photoFile && fs.existsSync(photoFile) ? b64(photoFile, 'image/png') : '', mentorName: mentor ? `${mentor.name} 멘토` : '', mentorRole: mentor ? `${mentor.title} ${mentor.years}년 차` : '' };
  const v = hashOf(d);
  const files = { og: path.join(OUT, `${slug}.png`), card: path.join(OUT, `${slug}-card.png`) };
  if (!(manifest[slug] === v && fs.existsSync(files.og) && fs.existsSync(files.card))) {
    for (const kind of ['og', 'card']) {
      const png = new Resvg(svgFor(kind, d), { font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: 'Pretendard' } }).render().asPng();
      fs.writeFileSync(files[kind], shrink(png));
    }
    manifest[slug] = v;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
  }
  return { og: `/${OUT}/${slug}.png`, card: `/${OUT}/${slug}-card.png`, v };
}
