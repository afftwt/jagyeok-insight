// 지금까지 쓴 칼럼(발행·초안) 목록을 tools/topic-history.md 로 만듭니다.
// 주제 선정 프롬프트(tools/topic-prompt.md)가 "이미 쓴 글"과 겹치지 않게 주제를 고르려면 이 목록이 필요합니다.
// GitHub Action 이 칼럼을 저장할 때마다 자동으로 새로 만듭니다. 직접 고치지 마세요.
// 직접 실행: node tools/list-columns.mjs
import fs from 'node:fs';
import YAML from 'yaml';

const DIR = 'content/columns';
const certName = Object.fromEntries((JSON.parse(fs.readFileSync('data/certs.json', 'utf8')).certs || []).map(c => [c.slug, c.name]));
const iso = v => { const d = new Date(v); return isNaN(d) ? '' : d.toISOString().slice(0, 10); };
const cell = s => String(s ?? '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim();

const rows = (fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => f.endsWith('.md')) : []).map(f => {
  const raw = fs.readFileSync(`${DIR}/${f}`, 'utf8').replace(/\r\n/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---/);
  let meta = {};
  try { meta = (m && YAML.parse(m[1])) || {}; } catch { /* 형식 오류는 칼럼 검사에서 알려 줍니다 */ }
  return {
    date: iso(meta.date), updated: iso(meta.updated), draft: meta.draft === true, scheduled: meta.draft !== true && iso(meta.date) > new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), author: meta.author || '',
    certs: [...[].concat(meta.certs || []).map(c => certName[c] || c), ...new Set([].concat(meta.category || []).concat(raw.slice(m ? m[0].length : 0).includes('학점은행제') ? ['학점은행제'] : []))].join(', '),
    title: meta.title || f, slug: meta.slug || '', description: meta.description || '',
  };
}).sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));

const out = [];
out.push('# 지금까지 쓴 칼럼 목록 (자동 생성)', '');
out.push('주제 선정 프롬프트가 중복을 피하기 위해 읽는 파일입니다. 칼럼을 저장하면 GitHub Action이 자동으로 갱신하므로 직접 고치지 마세요.');
out.push(`총 ${rows.length}편 (발행 ${rows.filter(r => !r.draft).length}, 초안 ${rows.filter(r => r.draft).length})`, '');
out.push('| 날짜 | 상태 | 작성자 | 종목 | 제목 | 주소 | 요약 |', '|---|---|---|---|---|---|---|');
for (const r of rows) out.push(`| ${r.date}${r.updated && r.updated !== r.date ? ` (수정 ${r.updated})` : ''} | ${r.draft ? '초안' : r.scheduled ? '예약' : '발행'} | ${cell(r.author)} | ${cell(r.certs) || '(공통)'} | ${cell(r.title)} | /columns/${r.slug}/ | ${cell(r.description)} |`);
out.push('');
fs.writeFileSync('tools/topic-history.md', out.join('\n'));
console.log(`tools/topic-history.md: ${rows.length}편`);
