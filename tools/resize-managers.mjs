// 멘토 사진을 화면 크기에 맞춰 미리 줄여 둡니다 (브라우저가 크게 축소하면 머리카락·윤곽이 깨져 보여요).
// 사용법: npm install --no-save sharp && node tools/resize-managers.mjs
// 원본: assets/managers/<id>.webp (정사각형)  →  <id>-480.webp, <id>-960.webp (4:5 세로, 1배·2배 화면용), <id>-160.webp (작은 동그라미용)
import fs from 'node:fs';
import sharp from 'sharp';

const { managers } = JSON.parse(fs.readFileSync('data/managers.json', 'utf8'));
for (const m of managers) {
  const src = `assets/managers/${m.id}.webp`;
  const img = sharp(src);
  const { width, height } = await img.metadata();
  // 4:5 세로로 가운데를 잘라 얼굴과 어깨가 들어가게
  const cw = Math.round(height * 4 / 5);
  const crop = { left: Math.max(0, Math.round((width - cw) / 2)), top: 0, width: Math.min(cw, width), height };
  for (const w of [480, 960]) {
    await sharp(src).extract(crop).resize({ width: w, height: Math.round(w * 5 / 4), kernel: 'lanczos3' })
      .sharpen({ sigma: 0.5 }).webp({ quality: 88, smartSubsample: true }).toFile(`assets/managers/${m.id}-${w}.webp`);
  }
  // 동그란 작은 사진(작성자 칸·상담 폼): 얼굴 중심 정사각형
  const side = Math.round(Math.min(width, height) * 0.62);
  await sharp(src).extract({ left: Math.round((width - side) / 2), top: Math.round(height * 0.08), width: side, height: side })
    .resize(160, 160, { kernel: 'lanczos3' }).sharpen({ sigma: 0.5 }).webp({ quality: 90 }).toFile(`assets/managers/${m.id}-160.webp`);
  // 칼럼 카드 이미지(tools/column-images.mjs)는 PNG만 읽어요. 없으면 카드에 사진·이름이 빠집니다.
  await sharp(`assets/managers/${m.id}-160.webp`).png().toFile(`assets/managers/${m.id}-160.png`);
  console.log(m.id, 'ok');
}
