// IndexNow: 새로 만들거나 바뀐 페이지 주소를 검색엔진(Bing, 네이버 등)에 알립니다.
//  - 사이트가 배포된 뒤 GitHub Action(.github/workflows/indexnow.yml)이 실행합니다.
//  - 방금 커밋(HEAD)에서 바뀐 html 중 sitemap.xml 에 있는 주소(검색 노출 대상)만 보냅니다.
// 직접 실행: node tools/indexnow.mjs          (마지막 커밋에서 바뀐 페이지)
//           node tools/indexnow.mjs --all    (sitemap 의 모든 주소. 처음 한 번 또는 전체를 다시 알릴 때)
//           node tools/indexnow.mjs --dry    (보내지 않고 목록만 출력)
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const ALL = process.argv.includes('--all'), DRY = process.argv.includes('--dry');
const cfg = JSON.parse(fs.readFileSync('data/certs.json', 'utf8'));
const key = cfg.site.indexNowKey || '';
if (!/^[a-f0-9]{16,128}$/.test(key)) { console.log('indexNowKey 가 없어 건너뜁니다.'); process.exit(0); }

const sitemap = fs.readFileSync('sitemap.xml', 'utf8');
const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
if (!listed.length) { console.log('sitemap.xml 에 주소가 없습니다.'); process.exit(0); }
const origin = new URL(listed[0]).origin, host = new URL(origin).host;
const inSitemap = new Set(listed);

let urls;
if (ALL) urls = listed;
else {
  let files = [];
  try { files = execSync('git diff --name-only HEAD~1 HEAD', { encoding: 'utf8' }).split('\n').filter(Boolean); }
  catch { console.log('이전 커밋을 찾지 못해 건너뜁니다.'); process.exit(0); }
  urls = [...new Set(files.filter(f => f === 'index.html' || f.endsWith('/index.html')).map(f => `${origin}/${f.replace(/index\.html$/, '')}`).filter(u => inSitemap.has(u)))];
  // sitemap.xml 이 바뀌었다면 새 주소가 생긴 것이므로 허브(칼럼 목록)도 함께 알립니다
  if (files.includes('sitemap.xml') && inSitemap.has(`${origin}/columns/`)) urls.push(`${origin}/columns/`);
  urls = [...new Set(urls)];
}
if (!urls.length) { console.log('알릴 페이지가 없습니다.'); process.exit(0); }
console.log(`${urls.length}개 주소:\n${urls.map(u => '  ' + u).join('\n')}`);
if (DRY) process.exit(0);

// 소유 확인 파일이 사이트에 올라와 있어야 합니다 (배포 직후에는 잠시 걸릴 수 있어 몇 번 다시 확인합니다)
const keyLocation = `${origin}/${key}.txt`;
let ok = false;
for (let i = 0; i < 6 && !ok; i++) {
  try { const r = await fetch(keyLocation); ok = r.ok && (await r.text()).trim() === key; } catch { /* 다시 시도 */ }
  if (!ok) await new Promise(r => setTimeout(r, 20000));
}
if (!ok) { console.error(`키 파일(${keyLocation})을 읽을 수 없습니다. 사이트 배포가 끝났는지 확인하세요.`); process.exit(1); }

for (let i = 0; i < urls.length; i += 10000) {
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host, key, keyLocation, urlList: urls.slice(i, i + 10000) }),
  });
  console.log(`IndexNow 응답: ${res.status} ${res.statusText}`);
  if (res.status === 429) { console.log('요청이 너무 잦습니다. 잠시 뒤 다시 실행하세요.'); process.exit(0); }
  if (!res.ok) { console.error(await res.text().catch(() => '')); process.exit(1); }
}
