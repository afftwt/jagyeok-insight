// 칼럼 자동 검사: content/columns/*.md 가 발행 가능한 상태인지 확인합니다.
//  - 발행 글(draft 가 아닌 글): 문제가 있으면 오류로 보고하고 종료 코드 1 (GitHub Action 에서 빌드를 멈춥니다)
//  - 초안(draft: true): 같은 문제를 경고로만 보여 줍니다. --strict 를 붙이면 초안도 오류로 봅니다 (발행 전 점검용)
// 실행: node tools/lint-columns.mjs [--strict] [파일 이름 일부]
// 규칙 자체는 tools/column-check.mjs 에 있어요 (관리자 화면 /admin 도 저장 전에 같은 규칙으로 검사해요).
import fs from 'node:fs';
import YAML from 'yaml';
import { checkColumn } from './column-check.mjs';

const STRICT = process.argv.includes('--strict');
const ONLY = process.argv.slice(2).find(a => !a.startsWith('--'));
const DIR = 'content/columns';
const certSlugs = new Set((JSON.parse(fs.readFileSync('data/certs.json', 'utf8')).certs || []).map(c => c.slug));

const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => f.endsWith('.md') && (!ONLY || f.includes(ONLY))) : [];
let errors = 0, warns = 0;

for (const f of files) {
  const { draft, issues } = checkColumn(fs.readFileSync(`${DIR}/${f}`, 'utf8'), certSlugs, YAML);
  report(f, issues, draft);
}

function report(f, issues, draft) {
  const isErr = i => i.fatal && (!draft || STRICT);
  const errs = issues.filter(isErr), ws = issues.filter(i => !isErr(i));
  errors += errs.length; warns += ws.length;
  const tag = draft ? '초안' : '발행';
  if (!issues.length) { console.log(`✓ ${f} (${tag})`); return; }
  console.log(`${errs.length ? '✗' : '△'} ${f} (${tag}) 오류 ${errs.length} · 경고 ${ws.length}`);
  errs.forEach(i => console.log(`   오류  ${i.msg}`));
  ws.forEach(i => console.log(`   경고  ${i.msg}`));
}

console.log(`\n검사한 칼럼 ${files.length}개 · 오류 ${errors} · 경고 ${warns}${STRICT ? ' (초안도 엄격하게 검사)' : ''}`);
if (errors) process.exit(1);
