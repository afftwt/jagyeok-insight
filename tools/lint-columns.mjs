// 칼럼 자동 검사: content/columns/*.md 가 발행 가능한 상태인지 확인합니다.
//  - 발행 글(draft 가 아닌 글): 문제가 있으면 오류로 보고하고 종료 코드 1 (GitHub Action 에서 빌드를 멈춥니다)
//  - 초안(draft: true): 같은 문제를 경고로만 보여 줍니다. --strict 를 붙이면 초안도 오류로 봅니다 (발행 전 점검용)
// 실행: node tools/lint-columns.mjs [--strict] [파일 이름 일부]
import fs from 'node:fs';
import YAML from 'yaml';

const STRICT = process.argv.includes('--strict');
const ONLY = process.argv.slice(2).find(a => !a.startsWith('--'));
const DIR = 'content/columns';
const BLOCKS = new Set(['answer', 'facts', 'define', 'steps', 'warn', 'case', 'memo', 'source', 'cta', 'faq']);
// 보장·과장 표현: 상담에서도 쓰지 않는 말입니다
const BANNED = ['합격시켜', '책임지고 합격', '최저가', '최단기', '100% 합격', '100%합격', '무조건 합격', '합격 보장', '합격을 보장', '확실히 합격', '반드시 합격', '누구나 합격'];
const LEFTOVERS = ['[확인 필요]', '[확인필요]', 'TODO', '(예시)', '[예시]', 'OO%', '00.0%', '0000년'];
const certSlugs = new Set((JSON.parse(fs.readFileSync('data/certs.json', 'utf8')).certs || []).map(c => c.slug));

const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => f.endsWith('.md') && (!ONLY || f.includes(ONLY))) : [];
let errors = 0, warns = 0;

for (const f of files) {
  const raw = fs.readFileSync(`${DIR}/${f}`, 'utf8').replace(/\r\n/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const issues = [];
  const add = (msg, fatal = true) => issues.push({ msg, fatal });
  if (!m) { add('맨 위에 --- 로 둘러싼 프런트매터(제목·주소 등)가 없습니다'); report(f, issues, false); continue; }
  let meta = {};
  try { meta = YAML.parse(m[1]) || {}; } catch (e) { add(`프런트매터를 읽을 수 없습니다: ${e.message.split('\n')[0]}`); }
  const body = m[2];
  const draft = meta.draft === true;

  // 프런트매터
  if (!meta.title) add('제목(title)이 없습니다');
  else if ([...String(meta.title)].length > 50) add(`제목이 ${[...String(meta.title)].length}자로 깁니다 (검색 결과에서 잘리지 않게 50자 이내)`, false);
  if (!/^[a-z0-9-]+$/.test(String(meta.slug || ''))) add('주소(slug)는 영문 소문자·숫자·하이픈만 쓸 수 있습니다');
  if (!meta.description) add('요약(description)이 없습니다');
  else { const n = [...String(meta.description)].length; if (n < 60 || n > 170) add(`요약이 ${n}자입니다 (60~170자 권장)`, false); }
  if (!meta.date || isNaN(new Date(meta.date))) add('발행일(date)이 없거나 형식이 잘못됐습니다 (예: 2026-12-07)');
  if (!meta.author) add('작성자(author)가 없습니다');
  for (const c of [].concat(meta.certs || [])) if (!certSlugs.has(c)) add(`관련 자격 "${c}" 가 data/certs.json 에 없습니다`);
  const isMentor = /멘토$/.test(String(meta.author || ''));
  if (isMentor && !meta.mentorNote) add('멘토가 작성자인데 멘토의 한마디(mentorNote)가 없습니다. 카드에 멘토 소개 문구가 대신 나옵니다', false);
  if (meta.mentorNote && !isMentor) add('멘토의 한마디(mentorNote)는 작성자가 멘토일 때만 화면에 나옵니다', false);
  if (meta.mentorNote && [...String(meta.mentorNote)].length > 80) add(`멘토의 한마디가 ${[...String(meta.mentorNote)].length}자입니다 (60자 이내 권장)`, false);
  const CATS = ['학점은행제'];
  for (const k of [].concat(meta.category || [])) if (!CATS.includes(k)) add(`카테고리 "${k}" 는 쓸 수 없습니다 (${CATS.join(', ')} 중에서 고르세요)`);
  if (![].concat(meta.certs || []).length && ![].concat(meta.category || []).length && !body.includes('학점은행제')) add('관련 자격이 없는 글은 카테고리(학점은행제)를 지정해야 칼럼 목록에서 분류됩니다');
  if (body.includes('학점은행제') && ![].concat(meta.category || []).includes('학점은행제')) add('본문에 학점은행제 내용이 있어 카테고리에 "학점은행제"가 자동으로 붙습니다. 관리자 카테고리 칸에도 넣어 두면 좋습니다', false);
  if (meta.summary) add('3줄 요약(summary)은 직답 블록과 겹칩니다. 새 형식에서는 비워 두세요', false);

  // 블록 구조
  const lines = body.split('\n');
  const found = { answer: 0, faq: 0, source: 0, cta: 0 };
  let open = null, faqQ = 0, faqA = 0, firstContent = null;
  lines.forEach((line, i) => {
    const n = i + 1;
    const o = line.match(/^:::[ \t]*([a-z]+)[ \t]*(.*)$/);
    const closeLine = /^:::[ \t]*$/.test(line);
    if (firstContent === null && line.trim()) firstContent = line.trim();
    if (o) {
      if (open) add(`${n}행: "${open.type}" 블록(${open.line}행)이 닫히지 않았는데 새 블록이 시작됩니다 (블록 안에 블록을 넣을 수 없습니다)`);
      if (!BLOCKS.has(o[1])) add(`${n}행: 알 수 없는 블록 ":::${o[1]}" (${[...BLOCKS].join(', ')} 중에서 쓰세요)`);
      open = { type: o[1], line: n };
      if (found[o[1]] !== undefined) found[o[1]]++;
      if (o[1] === 'cta') for (const sl of o[2].split(',').map(t => t.trim()).filter(Boolean)) if (!certSlugs.has(sl)) add(`${n}행: :::cta 의 종목 "${sl}" 가 data/certs.json 에 없습니다`);
      if (o[1] === 'faq') { faqQ = 0; faqA = 0; }
    } else if (closeLine) {
      if (!open) add(`${n}행: 닫는 ":::" 가 있는데 열린 블록이 없습니다`);
      else { if (open.type === 'faq' && (faqQ !== faqA || faqQ < 2)) add(`${open.line}행 faq: 질문(Q.) ${faqQ}개, 답(A.) ${faqA}개입니다. 질문마다 답이 있어야 하고 2개 이상 필요합니다`); open = null; }
    } else if (open && open.type === 'faq') {
      if (/^Q\.\s/.test(line)) faqQ++;
      if (/^A\.\s/.test(line)) faqA++;
    }
  });
  if (open) add(`${open.line}행: "${open.type}" 블록이 닫히지 않았습니다 (닫는 줄 ":::" 필요)`);
  if (!/^:::\s*answer\b/.test(firstContent || '')) add('글의 맨 처음은 :::answer 직답 블록이어야 합니다');
  if (found.answer !== 1) add(`:::answer 직답 블록이 ${found.answer}개입니다 (정확히 1개)`);
  if (found.faq < 1) add(':::faq 질문·답변 블록이 없습니다');
  if (found.source < 1) add(':::source 출처 블록이 없습니다');
  if (found.cta < 1) add(':::cta 본문 중간 버튼 블록이 없습니다 (종목 페이지로 이어지는 버튼을 1~2개 넣으세요)');
  if (found.cta > 3) add(`:::cta 가 ${found.cta}개입니다 (1~2개 권장)`, false);
  const firstH2 = lines.findIndex(l => /^## /.test(l)), firstCta = lines.findIndex(l => /^:::[ \t]*cta\b/.test(l));
  if (firstCta >= 0 && firstH2 >= 0 && firstCta < firstH2) add(':::cta 는 첫 소제목(##) 뒤에 넣으세요. 직답과 핵심 수치 바로 아래에는 두지 않습니다', false);

  // 직답 길이 (어절 수)
  const ans = body.match(/^:::[ \t]*answer[^\n]*\n([\s\S]*?)\n:::[ \t]*$/m);
  if (ans) { const w = ans[1].trim().split(/\s+/).length; if (w < 20 || w > 80) add(`직답이 ${w}어절입니다 (30~70어절 권장, AI가 그대로 인용하기 좋은 길이)`, false); }

  // 표 아래에는 출처줄
  for (let i = 0; i < lines.length; i++) {
    if (/^\|.*\|\s*$/.test(lines[i]) && !/^\|.*\|\s*$/.test(lines[i + 1] || '')) {
      let j = i + 1; while (j < lines.length && !lines[j].trim()) j++;
      if (!/^:::[ \t]*source\b/.test(lines[j] || '')) add(`${i + 1}행 근처 표 아래에 :::source 출처줄이 없습니다`);
    }
  }

  // 남은 표시, 금지 표현, 표기
  const text = body;
  for (const w of LEFTOVERS) if (text.includes(w) || String(meta.title || '').includes(w)) add(`"${w}" 표시가 남아 있습니다. 확인한 값으로 바꾸세요`);
  for (const w of BANNED) if (text.includes(w) || String(meta.description || '').includes(w) || String(meta.mentorNote || '').includes(w)) add(`보장·과장 표현 "${w}" 은 쓰지 않습니다`);
  if (/자격인사이트(?!\.kr)/.test(text)) add('브랜드는 "자격 인사이트"로 띄어 씁니다', false);
  if (/cert ?insight|Cert Insight|CertInsight|certInsight/.test(text.replace(/certinsight/g, ''))) add('영문 브랜드는 소문자 한 단어 "certinsight"만 씁니다', false);
  if (!/\d{4}년 \d{1,2}월/.test(text)) add('"2026년 12월 확인"처럼 기준 시점(연·월)이 본문에 없습니다', false);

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
