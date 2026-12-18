// 멘토 명함을 PNG로 저장합니다 (명함/ 폴더, Git에는 올리지 않음).
// 준비: 로컬 미리보기 서버가 http://localhost:4180 에서 실행 중이어야 해요 (node .claude/serve.mjs).
// 사용법: node tools/export-cards.mjs     → 명함/명함_<이름>_멘토.png (2280×1266, 3배 해상도)
// 사진이 늦게 뜨면 빈 칸으로 찍혀서, 명함마다 새 브라우저 프로필을 쓰고 15초까지 기다려요.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const { managers } = JSON.parse(fs.readFileSync('data/managers.json', 'utf8'));
fs.mkdirSync('명함', { recursive: true });
for (const m of managers) {
  const out = path.resolve('명함', `명함_${m.name}_멘토.png`);
  execFileSync(EDGE, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=3',
    '--window-size=760,422', '--virtual-time-budget=15000', `--user-data-dir=${path.resolve(process.env.TEMP || '.', 'edge-card-' + m.id)}`,
    `--screenshot=${out}`, `http://localhost:4180/managers/?card=${m.id}`], { stdio: 'ignore' });
  console.log(out);
}
