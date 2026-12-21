// 자격 인사이트 사이트 생성기
// 사용법: node build.mjs            (기획 메모 포함, ?memo 로만 보임)
//         node build.mjs --release  (기획 메모·목업 안내 바 제거)
// 입력: data/certs.json (종목 목록·본문), data/stats.json (collect.mjs 로 수집한 합격률), src/index.html (메인 틀)
// 출력: index.html, certs/index.html, certs/<slug>/index.html, sitemap.xml, robots.txt, 옛 주소 연결 페이지
import fs from 'node:fs';
import { marked } from 'marked';
import YAML from 'yaml';
import { makeColumnImages } from './tools/column-images.mjs';

const RELEASE = process.argv.includes('--release');
const cfg = JSON.parse(fs.readFileSync('data/certs.json', 'utf8'));

// 담당 멘토: data/managers.json (칼럼 작성자 이름에 멘토 이름이 들어가면 서로 연결)
const MANAGERS = fs.existsSync('data/managers.json') ? JSON.parse(fs.readFileSync('data/managers.json', 'utf8')).managers : [];
const managerOf = author => MANAGERS.find(m => String(author || '').includes(m.name));

// 예약 발행: 발행일(date) + 발행 시간(time, 한국 시간, 1시간 단위)이 지나야 사이트에 나와요.
// GitHub Action(build.yml)이 매시간 다시 빌드해서, 시간이 된 글을 자동으로 공개합니다. 발행 시간을 비우면 그날 0시예요.
const NOW = process.env.BUILD_NOW ? Date.parse(process.env.BUILD_NOW) : Date.now(); // BUILD_NOW 는 예약 발행 시험용 (예: 2026-12-12T00:30:00+09:00)
const pubTime = v => {
  if (typeof v === 'number' && v >= 0 && v < 1440) return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`; // YAML 1.1 식 10:00 → 600
  const m = String(v ?? '').trim().match(/^(\d{1,2}):(\d{2})$/);
  return m && +m[1] < 24 ? `${m[1].padStart(2, '0')}:${m[2]}` : '00:00';
};
const publishedAt = (date, time) => `${date}T${pubTime(time)}:00+09:00`;
const isLive = x => process.env.INCLUDE_DRAFTS || new Date(x.published) <= NOW;
const PUBLISH_HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`);

// 자격 칼럼: content/columns/*.md (관리자 화면 Pages CMS에서 작성 → 저장하면 GitHub Action이 다시 빌드)
const COLUMNS = (fs.existsSync('content/columns') ? fs.readdirSync('content/columns') : [])
  .filter(f => f.endsWith('.md'))
  .map(f => {
    const raw = fs.readFileSync(`content/columns/${f}`, 'utf8');
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    const meta = (m && YAML.parse(m[1])) || {};
    const slug = String(meta.slug || f.replace(/\.md$/, '')).trim().toLowerCase().replace(/[^a-z0-9가-힣-]+/g, '-').replace(/^-+|-+$/g, '');
    const d = meta.date ? new Date(meta.date) : fs.statSync(`content/columns/${f}`).mtime;
    const date = isNaN(d) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
    return { ...meta, slug, file: f, date, published: publishedAt(date, meta.time), body: m ? m[2] : raw, certs: [].concat(meta.certs || []).filter(Boolean), category: [...new Set([].concat(meta.category || []).filter(Boolean).concat((m ? m[2] : raw).includes('학점은행제') ? ['학점은행제'] : []))] };
  })
  .filter(c => c.title && (!c.draft || process.env.INCLUDE_DRAFTS) && isLive(c))
  .sort((a, b) => b.date.localeCompare(a.date));
// 공지사항: content/notices/*.md (관리자 화면 Pages CMS의 "공지사항"에서 작성). 상단 고정(pinned) 글이 맨 위, 나머지는 최신순.
const NOTICE_CATS = ['공지', '행정절차', '개강반 안내', '이벤트'];
const NOTICES = (fs.existsSync('content/notices') ? fs.readdirSync('content/notices') : [])
  .filter(f => f.endsWith('.md'))
  .map(f => {
    const raw = fs.readFileSync(`content/notices/${f}`, 'utf8');
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    const meta = (m && YAML.parse(m[1])) || {};
    const slug = String(meta.slug || f.replace(/\.md$/, '')).trim().toLowerCase().replace(/[^a-z0-9가-힣-]+/g, '-').replace(/^-+|-+$/g, '');
    const d = meta.date ? new Date(meta.date) : fs.statSync(`content/notices/${f}`).mtime;
    const date = isNaN(d) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
    const category = NOTICE_CATS.includes(meta.category) ? meta.category : '공지';
    return { ...meta, slug, file: f, date, published: publishedAt(date, meta.time), category, pinned: Boolean(meta.pinned), body: m ? m[2] : raw };
  })
  .filter(n => n.title && (!n.draft || process.env.INCLUDE_DRAFTS) && isLive(n))
  .sort((a, b) => (b.pinned - a.pinned) || b.date.localeCompare(a.date) || b.file.localeCompare(a.file));
// 학습자 후기: content/reviews/*.md (관리자 화면 Pages CMS의 "학습자 후기"). 게시 동의(consent)를 켠 후기만 사이트에 나와요.
const REVIEWS = (fs.existsSync('content/reviews') ? fs.readdirSync('content/reviews') : [])
  .filter(f => f.endsWith('.md'))
  .map(f => {
    const raw = fs.readFileSync(`content/reviews/${f}`, 'utf8');
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    const meta = (m && YAML.parse(m[1])) || {};
    const slug = String(meta.slug || f.replace(/\.md$/, '')).trim().toLowerCase().replace(/[^a-z0-9가-힣-]+/g, '-').replace(/^-+|-+$/g, '');
    const d = meta.date ? new Date(meta.date) : fs.statSync(`content/reviews/${f}`).mtime;
    const date = isNaN(d) ? new Date().toISOString().slice(0, 10) : d.toISOString().slice(0, 10);
    return { ...meta, slug, file: f, date, published: publishedAt(date, meta.time), body: m ? m[2] : raw };
  })
  .filter(r => r.title && r.consent === true && (!r.draft || process.env.INCLUDE_DRAFTS) && isLive(r))
  .sort((a, b) => b.date.localeCompare(a.date) || b.file.localeCompare(a.file));
// 자격증별 '이 자격증만의 포인트' 섹션과 추가 FAQ (형제 자격증 페이지와의 중복을 줄이는 고유 내용)
const POINTS = fs.existsSync('data/cert-points.json') ? JSON.parse(fs.readFileSync('data/cert-points.json', 'utf8')).points : {};
const stats = fs.existsSync('data/stats.json') ? JSON.parse(fs.readFileSync('data/stats.json', 'utf8')) : { certs: [] };
const SITE = cfg.site.url.replace(/\/$/, '');
const NAME = cfg.site.name;
// 브랜드 표기 규칙: 한글명은 "자격 인사이트"(띄어쓰기), 영문명은 반드시 "certinsight"(한 단어, 소문자). 다른 영문 표기는 쓰지 않습니다.
const asOf = (stats.fetchedAt || new Date().toISOString()).slice(0, 10);
// 글꼴: Pretendard '동적 서브셋'(페이지에 쓰인 글자 묶음만 작게 받아요). 전체 글꼴은 굵기마다 약 766KB라 첫 화면 글꼴 적용이 늦었어요.
const FONT = '<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin><link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard-dynamic-subset.min.css">';

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// 모든 페이지 상단 오른쪽의 카카오톡 문의 버튼 (휴대폰 폭에서는 하단 고정 바가 대신하므로 CSS 로 숨김)
const HDR_KAKAO = `<a class="btn btn-kakao hdr-kakao" href="${esc(cfg.site.kakaoChat || '#')}" target="_blank" rel="noopener">카카오톡 문의</a>`;

// ---- 칼럼 블록 문법 ("성적증명서 노트") ------------------------------------
// 본문에 ::: 종류 제목 ... ::: 로 쓰면 정해진 모양의 HTML 로 바뀌고, faq·steps 는 구조화 데이터(FAQPage·HowTo)로도 나갑니다.
// 종류: answer(직답) facts(핵심 수치) define(정의) steps(절차) warn(주의) case(사례) memo(멘토 메모) source(출처) cta(본문 중간 버튼) faq(질문·답변)
const NOTE_TYPES = new Set(['answer', 'facts', 'define', 'steps', 'warn', 'case', 'memo', 'source', 'cta', 'faq']);
const mdPlain = t => String(t).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
function noteBlocks(body, ctx = {}) {
  const out = { html: [], faq: [], howto: [] };
  const blk = t => marked.parse(t);
  const render = (type, head, inner) => {
    const parts = head.split('|').map(t => t.trim());
    if (type === 'answer') return `<aside class="nb nb-answer"><span class="nb-stamp">${esc(head || '결론')}</span><div class="nb-body">${blk(inner)}</div></aside>`;
    if (type === 'facts') {
      const cells = inner.split('\n').map(l => l.split('|').map(t => t.trim())).filter(c => c[0] && c[1]);
      return `<div class="nb nb-facts">${cells.map(c => `<div><b>${esc(c[0])}</b><span>${esc(c[1])}</span>${c[2] ? `<small>${esc(c[2])}</small>` : ''}</div>`).join('')}</div>`;
    }
    if (type === 'define') return `<div class="nb nb-define"><span class="nb-tag">정의</span><p class="nb-title">${esc(head)}</p>${blk(inner)}</div>`;
    if (type === 'steps') {
      const items = inner.split('\n').map(l => l.match(/^\s*\d+[.)]\s+(.*)$/)).filter(Boolean).map(m => mdPlain(m[1]));
      if (items.length) out.howto.push({ name: parts[0] || '절차', steps: items });
      return `<div class="nb nb-steps"><p class="nb-title">${esc(parts[0] || '순서')}${parts[1] ? `<em>${esc(parts[1])}</em>` : ''}</p>${blk(inner)}</div>`;
    }
    if (type === 'warn') return `<aside class="nb nb-warn"><span class="nb-tag">${esc(head || '주의')}</span>${blk(inner)}</aside>`;
    if (type === 'case') return `<div class="nb nb-case"><span class="nb-tag">${esc(parts[0] || '사례')}</span>${parts[1] ? `<p class="nb-title">${esc(parts[1])}</p>` : ''}${blk(inner)}</div>`;
    if (type === 'memo') return `<aside class="nb nb-memo"><span class="nb-tag">멘토 메모${head ? ` · ${esc(head)}` : ''}</span>${blk(inner)}</aside>`;
    if (type === 'source') return `<div class="nb nb-source">${blk(inner)}</div>`;
    if (type === 'cta') {
      const slugs = head ? head.split(',').map(t => t.trim()).filter(Boolean) : [];
      const picked = (slugs.length ? slugs.map(s => certBySlug(s)) : (ctx.certs || []).slice(0, 1)).filter(Boolean).slice(0, 3);
      const R0 = ctx.R || '';
      const consult = `${R0}consult/?${picked[0] ? `cert=${encodeURIComponent(picked[0].name)}&` : ''}from=column-mid`;
      const main = picked.length ? picked.map(c => `<a class="btn" href="${R0}certs/${c.slug}/">${esc(c.name)} 시험 정보 보기 →</a>`).join('') : `<a class="btn" href="${R0}eligibility/">응시자격 자가진단 →</a>`;
      return `<aside class="nb nb-cta"><div class="nb-cta-text">${blk(inner)}</div><div class="nb-cta-btns">${main}<a class="nb-cta-sub" href="${consult}">무료 상담 신청</a></div></aside>`;
    }
    if (type === 'faq') {
      const qa = inner.split(/^Q\.\s*/m).map(t => t.trim()).filter(Boolean).map(t => { const [q, ...r] = t.split('\n'); return [q.trim(), r.join('\n').replace(/^\s*A\.\s*/, '').trim()]; }).filter(([q, a]) => q && a);
      qa.forEach(([q, a]) => out.faq.push([mdPlain(q), mdPlain(a)]));
      return `<dl class="nb nb-faq">${qa.map(([q, a]) => `<dt><i>Q</i>${marked.parseInline(q)}</dt><dd><i>A</i><div>${blk(a)}</div></dd>`).join('')}</dl>`;
    }
    return '';
  };
  const src = String(body).replace(/\r\n/g, '\n').replace(/^:::[ \t]*([a-z]+)[ \t]*([^\n]*)\n([\s\S]*?)\n:::[ \t]*$/gm, (m, type, head, inner) => {
    if (!NOTE_TYPES.has(type)) return m;
    return `\n@@NB${out.html.push(render(type, head.trim(), inner.trim())) - 1}@@\n`;
  });
  out.src = src;
  out.fill = html => html.replace(/<p>@@NB(\d+)@@<\/p>/g, (_, i) => out.html[+i]);
  return out;
}
const fmt = n => Number(n).toLocaleString('ko-KR');
const avg = a => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1);
const ld = obj => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
const field = id => cfg.fields.find(f => f.id === id);
const certBySlug = slug => cfg.certs.find(c => c.slug === slug);
// 칼럼 카테고리: 종목과 무관하게 글에 직접 지정하는 분류 (목록의 분야 필터와 칩에 함께 나옵니다)
const COL_CATS = [{ id: 'credit', name: '학점은행제', color: '#c24e0c' }];
const isReady = c => Boolean(c.content?.ready);

// 종목별 통계 → 공통 모양
//   API 통계(data/stats.json): 연도별 필기·실기
//   수동 통계(data/manual-stats.json): 회차별 1차·2차 (나무의사·소방시설관리사처럼 API가 없는 자격)
const manual = fs.existsSync('data/manual-stats.json') ? JSON.parse(fs.readFileSync('data/manual-stats.json', 'utf8')) : {};
const rate1 = (p, n) => (n ? (p / n * 100) : 0).toFixed(1);
function statOf(c) {
  const m = manual[c.slug];
  if (m && (m.rounds || []).length >= 2) {
    const rs = [...m.rounds].sort((a, b) => a.round - b.round)
      .map(r => ({ label: `제${r.round}회${r.year ? `(${r.year}년)` : ''}`, axis: `${r.round}회`,
        written: { examined: r.first.examined, passed: r.first.passed, passRate: rate1(r.first.passed, r.first.examined) },
        practical: { examined: r.second.examined, passed: r.second.passed, passRate: rate1(r.second.passed, r.second.examined) } }));
    return pack(rs, { k1: '1차', k2: '2차', unit: '회', unitName: '회차', org: m.org, src: `출처: ${m.source}, ${m.fetchedAt} 확인 · 합격률 = 합격자 ÷ 응시자 (${m.note || '1차·2차 각각'})` });
  }
  const s = stats.certs.find(x => x.jmCd === c.jmCd && x.hasData);
  if (!s) return null;
  const ys = [...s.years].reverse().filter(y => y.written?.examined && y.practical?.examined)
    .map(y => ({ label: `${y.year}년`, axis: `${y.year}년`,
      written: { ...y.written, passRate: Number(y.written.passRate).toFixed(1) }, practical: { ...y.practical, passRate: Number(y.practical.passRate).toFixed(1) } }));
  return pack(ys, { k1: '필기', k2: '실기', unit: '년', unitName: '연도', org: '한국산업인력공단',
    src: `출처: 한국산업인력공단 산업인력 국가기술자격 통계 정보(공공데이터포털), ${asOf} 조회 · 합격률 = 합격자 ÷ 응시자` });
}
function pack(ys, meta) {
  if (ys.length < 2) return null;
  const pick = (k, f) => ys.map(y => Number(y[k][f]));
  const first = ys[0], last = ys[ys.length - 1];
  return { ...meta, years: ys.map(y => y.axis), labels: ys.map(y => y.label),
    w: { rate: pick('written', 'passRate'), n: pick('written', 'examined'), pass: pick('written', 'passed') },
    p: { rate: pick('practical', 'passRate'), n: pick('practical', 'examined'), pass: pick('practical', 'passed') },
    first, last, firstL: first.label, lastL: last.label, span: `${first.label.replace(/\(.*\)/, '')}~${last.label.replace(/\(.*\)/, '')}` };
}

function write(path, html) {
  if (RELEASE) {
    html = html.replace(/<div class="memo"[^>]*>[\s\S]*?<\/div>/g, '')
               .replace(/<div class="mock-bar"><div class="wrap">[\s\S]*?<\/div><\/div>/g, '');
  }
  const dir = path.split('/').slice(0, -1).join('/');
  if (dir) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path, html);
}

// 공통 조각 ------------------------------------------------------------
const certUrl = (R, c) => `${R}certs/${c.slug}/`;
const megaCols = (R, cur) => cfg.fields.map(f => {
  const items = cfg.certs.filter(c => c.field === f.id);
  return `<div class="mcol"><a class="mhub" href="${R}certs/#${f.id}"><span class="dot" style="background:${f.color}"></span>${f.name}<small>${items.length}개 자격</small></a>` +
    items.map(c => `<a href="${certUrl(R, c)}"${c.slug === cur ? ' class="cur" aria-current="page"' : ''}>${c.name}</a>`).join('') + '</div>';
}).join('\n');
const footerCols = R => cfg.fields.map(f =>
  `<div><h5>${f.name}</h5>${cfg.certs.filter(c => c.field === f.id).map(c => `<a href="${certUrl(R, c)}">${c.name}</a>`).join('')}</div>`).join('\n');
const megaPromo = R => `<div class="mpromo"><b>분야별로 비교해 보세요</b><p>분야별 허브에서 자격증과 시험 정보를 확인할 수 있어요.</p><a class="btn btn-navy" href="${R}certs/">자격증 전체 보기</a><div class="memo" style="margin:14px 0 0"><b>드롭다운</b> · 중분류 이름은 자격증 허브(/certs/)의 해당 탭으로, 소분류는 종목 상세로 연결됩니다. data/certs.json 에서 자동 생성됩니다.</div></div>`;
// 상단 메뉴: 모든 페이지가 이 함수 하나를 씁니다. 메뉴를 더하거나 순서를 바꿀 때는 GNB_ITEMS 만 고치면 돼요.
// (홈은 src/index.html 의 {{GNB}}, 모바일 메뉴는 assets/menu.js 가 이 메뉴를 그대로 읽어 만듭니다.)
// 항목: [주소, 이름] 은 일반 탭, { label, items } 는 마우스를 올리면 펼쳐지는 묶음(중분류)이에요.
const GNB_ITEMS = [
  ['eligibility', '응시자격'],
  { label: '데이터', items: [['appointment', '선임 기준', '내 자격증으로 선임될 수 있는 곳'], ['schedule', '시험일정', '회차별 접수·시험·발표 일정'], ['jobs', '취업·연봉', '분야별 취업처와 연봉 분포']] },
  ['columns', '자격 칼럼'],
  ['notices', '공지사항'],
  ['managers', '담당 멘토'],
  ['reviews', '학습자 후기'],
];
const GNB = (R, on = '', cur) => `<nav class="gnb"><div class="has-mega"><a class="mtrigger${on === 'certs' ? ' on' : ''}" href="${R}certs/">자격증<span class="caret">▾</span></a><div class="mega"><div class="wrap">${megaCols(R, cur)}${megaPromo(R)}</div></div></div>${GNB_ITEMS.map(it => {
  if (Array.isArray(it)) return `<a ${on === it[0] ? 'class="on" aria-current="page" ' : ''}href="${R}${it[0]}/">${it[1]}</a>`;
  const act = it.items.some(([k]) => k === on);
  return `<div class="has-drop"><a class="dtrigger${act ? ' on' : ''}" href="${R}${it.items[0][0]}/" aria-haspopup="true">${it.label}<span class="caret">▾</span></a><div class="drop">${it.items.map(([k, t, d]) => `<a ${on === k ? 'class="on" aria-current="page" ' : ''}href="${R}${k}/"><b>${t}</b><span>${d}</span></a>`).join('')}</div></div>`;
}).join('')}</nav>`;

// 모든 페이지 공통 상단 (2026-12 개편): 보조 링크 줄 + 로고·자격증 검색 줄 + 메뉴 줄. 스타일은 assets/header.css, 검색은 assets/search.js.
// consult: 무료 상담 링크 (R 뒤에 붙는 주소, '#'으로 시작하면 그 페이지 안 위치)
const HEADER = (R, on = '', cur, consult = 'consult/?from=header') => `<div class="sh-util"><div class="wrap"><span>기사·산업기사 응시자격 · 학점은행제 · 시험정보</span><div class="util-links"><a href="${R}notices/">공지사항</a><a href="${R}managers/">담당 멘토</a><a href="${R}reviews/">학습자 후기</a><a href="${esc(cfg.site.kakaoChat || '#')}" target="_blank" rel="noopener">카카오톡 문의</a></div></div></div>
<header class="sh"><div class="wrap hd-main" data-mnav-host><a class="logo" href="${R || './'}">${LOGO(R)}</a><form class="search" role="search" autocomplete="off" action="${R}certs/"><input type="search" placeholder="찾으시는 자격증명을 입력하세요" aria-label="자격증 검색" aria-autocomplete="list"><button>검색</button><div class="results" role="listbox" hidden></div></form><div class="hd-links"><a href="${R}eligibility/#check">응시자격 진단</a><a href="${R}schedule/">시험일정</a></div></div>
<div class="hd-nav"><div class="wrap">${GNB(R || './', on, cur)}<a class="hd-consult" data-mnav-cta href="${consult.startsWith('#') ? '' : R}${consult}">무료 상담</a></div></div></header><script src="${R}assets/search.js" defer></script>`;

// 사업자 정보 · 공통 푸터
const BIZ = cfg.site.business || {};
const bizLine = () => [`상호 ${BIZ.name}`, `대표 ${BIZ.ceo}`, `사업자등록번호 ${BIZ.bizNo}`, `주소 ${BIZ.address}`, `대표 연락처 ${BIZ.phone}`, `개인정보 보호책임자 ${BIZ.privacyOfficer}`].map(esc).join(' · ');
// 모든 페이지 공통 푸터: 분야별 전체 자격 목록 + 서비스 + 사업자 정보 (스타일은 assets/footer.css)
// 공식 외부 채널(카페·블로그·SNS): data/certs.json 의 site.channels 에 추가하면 푸터 '운영'과 Organization sameAs 에 함께 반영됩니다.
const CHANNELS = (cfg.site.channels || []).filter(c => c && c.url);
// 목차·바로가기로 이동할 때 상단 고정 바(헤더 + 페이지별 고정 탭)에 내용이 가리지 않도록,
// 실제 고정 바 높이를 재서 scroll-padding-top 으로 둡니다. 화면 크기가 바뀌면 다시 잽니다.
// 새 상단(header.sh)은 키가 162px이지만 top:-98px 이라 스크롤 중에는 아래 64px만 남아요. 그래서 '남는 높이'(top + 높이)로 계산해요.
const SCROLL_FIX = `<script>(function(){var d=document.documentElement;function f(){var h=0;document.querySelectorAll('header,.toc,.tabbar,[data-sticky]').forEach(function(e){var s=getComputedStyle(e);var b=(parseFloat(s.top)||0)+e.offsetHeight;if((s.position==='sticky'||s.position==='fixed')&&e.offsetHeight&&b>0&&b<240)h=Math.max(h,b)});d.style.scrollPaddingTop=(h+16)+'px'}f();addEventListener('resize',f);addEventListener('load',f)})();</script>`;
const FOOTER_CSS = R => `<link rel="stylesheet" href="${R}assets/footer.css"><link rel="stylesheet" href="${R}assets/header.css">`;
const link2 = (R, slug, t) => `<a href="${R}certs/${slug}/" style="text-decoration:underline">${t}</a>`;
const siteFooter = R => `<footer class="site-footer"><div class="wrap">
  <div class="memo"><b>⑨ 푸터</b> · 모든 페이지에 전체 자격 목록을 일반 텍스트 링크로 넣어 검색엔진이 모든 종목 페이지를 찾게 합니다.</div>
  <div class="fgrid">
${footerCols(R)}
    <div><h5>서비스</h5><a href="${R}consult/?from=footer">무료 상담 신청</a><a href="${R}certs/">자격증 전체</a><a href="${R}eligibility/">응시자격</a><a href="${R}appointment/">선임 기준</a><a href="${R}schedule/">시험일정</a><a href="${R}jobs/">취업·연봉</a></div>
    <div><h5>운영</h5><a href="${R}notices/">공지사항</a><a href="${R}reviews/">학습자 후기</a><a href="${R}managers/">담당 멘토</a>${CHANNELS.map(c => `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.name)}</a>`).join('')}<a href="${R}data-policy/">데이터 정책</a><a href="${R}privacy/"><b>개인정보처리방침</b></a></div>
  </div>
  <div class="biz">${bizLine()}<br>
  본 사이트는 공공기관이 아닌 민간 서비스이며, 자격·법령 정보는 반드시 공식 기관에서 최신 기준을 확인하세요.</div>
</div></footer><script src="${R}assets/menu.js" defer></script><script src="${R}assets/track.js" data-start="${BIZ.privacyEffective}" defer></script>${R === './' ? '' : `<div class="site-mbar"><a class="btn btn-kakao" href="${esc(cfg.site.kakaoChat || '#')}" target="_blank" rel="noopener">카카오톡 상담</a><a class="btn" href="${R}consult/?from=mbar">무료 상담</a></div>`}${SCROLL_FIX}`;

// 공식 로고 (assets/brand/, tools/make-brand.mjs 로 생성)
const LOGO = R => `<img src="${R}assets/brand/logo.webp" alt="${NAME}" width="673" height="189">`;
function headTags({ title, desc, path, index = true, type = 'website', image = SITE + '/assets/brand/og-default.png' }) {
  const url = SITE + encodeURI(path);
  return [
    '<link rel="icon" type="image/png" sizes="32x32" href="/assets/brand/mark-32.png">',
    '<link rel="icon" type="image/png" sizes="192x192" href="/assets/brand/mark-192.png">',
    '<link rel="apple-touch-icon" href="/assets/brand/apple-touch-icon.png">',
    `<meta property="og:image" content="${esc(image)}">`,
    `<link rel="canonical" href="${url}">`,
    `<link rel="alternate" type="application/rss+xml" title="${NAME} 칼럼·공지" href="${SITE}/rss.xml">`,
    index ? '' : '<meta name="robots" content="noindex, follow">',
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:site_name" content="${NAME}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${url}">`,
    '<meta property="og:locale" content="ko_KR">',
  ].filter(Boolean).join('\n');
}
const crumbLd = items => ld({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })) });

// 상단 자격증 검색 (assets/search.js): 자격증 목록은 data/certs.json 에서 만들어요.
{
  const data = cfg.certs.map(c => ({ n: c.name, f: (cfg.fields.find(f => f.id === c.field) || {}).name || '', k: c.grade || '', u: `/certs/${c.slug}/` }));
  fs.writeFileSync('assets/search.js', `// build.mjs 가 만드는 파일이에요. 직접 고치지 말고 build.mjs 를 고치세요.
(function () {
  var DATA = ${JSON.stringify(data)};
  var norm = function (s) { return String(s).replace(/\s/g, '').toLowerCase(); };
  [].forEach.call(document.querySelectorAll('form.search'), function (form) {
    var q = form.querySelector('input'), r = form.querySelector('.results');
    if (!q || !r) return;
    function search() {
      var s = norm(q.value);
      r.innerHTML = '';
      r.hidden = !s;
      if (!s) return [];
      // 분야명이 같거나 이름이 검색어로 시작하면 먼저, 이름 중간에 들어 있으면 그다음 (예: '전기' → 전기기사가 산업안전기사보다 먼저)
      var score = function (d) { var n = norm(d.n), f = norm(d.f); return (f === s || n.indexOf(s) === 0) ? 0 : n.indexOf(s) > -1 ? 1 : norm(d.f + d.k).indexOf(s) > -1 ? 2 : 9; };
      var found = DATA.map(function (d, i) { return { d: d, s: score(d), i: i }; }).filter(function (x) { return x.s < 9; })
        .sort(function (a, b) { return a.s - b.s || a.i - b.i; }).map(function (x) { return x.d; });
      found.forEach(function (d) {
        var a = document.createElement('a'); a.href = d.u; a.setAttribute('role', 'option'); a.textContent = d.n;
        var sm = document.createElement('small'); sm.textContent = d.f; a.appendChild(sm); r.appendChild(a);
      });
      if (!found.length) { var p = document.createElement('p'); p.textContent = '다른 자격증명이나 분야명(예: 안전, 전기)으로 찾아보세요.'; r.appendChild(p); }
      return found;
    }
    q.addEventListener('input', search);
    q.addEventListener('focus', function () { if (q.value) search(); });
    form.addEventListener('submit', function (e) { var f = search(); if (f.length) { e.preventDefault(); location.href = f[0].u; } });
    q.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') r.hidden = true;
      if (e.key === 'ArrowDown') { var a = r.querySelector('a'); if (a) { e.preventDefault(); a.focus(); } }
    });
    r.addEventListener('keydown', function (e) {
      var a = document.activeElement;
      if (e.key === 'ArrowDown' && a.nextElementSibling) { e.preventDefault(); a.nextElementSibling.focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); (a.previousElementSibling || q).focus(); }
      if (e.key === 'Escape') { r.hidden = true; q.focus(); }
    });
    document.addEventListener('click', function (e) { if (!form.contains(e.target)) r.hidden = true; });
  });
})();
`);
}

// 1) 메인 ---------------------------------------------------------------
{
  const R = '';
  const title = '자격 인사이트 | 응시자격부터 합격까지 자격증 무료 상담';
  const desc = '학력·경력이 부족한 분들이 학점은행제로 기사·산업기사 응시자격을 갖추도록 돕는 자격증 정보·무료 상담 서비스입니다.';
  let h = fs.readFileSync('src/index.html', 'utf8');
  // 검색엔진 소유 확인 태그 (data/certs.json 의 site.verification)
  const V = cfg.site.verification || {};
  const verify = [V.google && `<meta name="google-site-verification" content="${esc(V.google)}">`, V.naver && `<meta name="naver-site-verification" content="${esc(V.naver)}">`, V.bing && `<meta name="msvalidate.01" content="${esc(V.bing)}">`].filter(Boolean).join('\n');
  const head = headTags({ title, desc, path: '/' }) + '\n' + (verify ? verify + '\n' : '') + FOOTER_CSS('./') + '\n' +
    ld({ '@context': 'https://schema.org', '@type': 'WebSite', name: NAME, alternateName: [cfg.site.nameEn, cfg.site.displayUrl].filter(Boolean), url: SITE + '/', inLanguage: 'ko-KR' }) + '\n' +
    // 브랜드 엔티티: 한 줄 정의와 외부 공식 채널(네이버 카페·카카오톡 채널)을 같은 브랜드로 묶습니다.
    ld({ '@context': 'https://schema.org', '@type': 'Organization', '@id': SITE + '/#org', name: NAME, alternateName: [cfg.site.nameEn, cfg.site.displayUrl].filter(Boolean), url: SITE + '/',
      description: cfg.site.definition, logo: SITE + '/assets/brand/mark-192.png', image: SITE + '/assets/brand/logo.png', parentOrganization: { '@type': 'Organization', name: BIZ.name },
      ...(MANAGERS.length ? { employee: MANAGERS.map(m => ({ '@type': 'Person', '@id': `${SITE}/managers/#${m.id}`, name: m.name })) } : {}),
      sameAs: [...CHANNELS.map(c => c.url), ...(cfg.site.sameAs || []), String(cfg.site.kakaoChat || '').replace(/\/chat$/, '')].filter(Boolean) });
  // ── 메인 홈 내용 (2026-12 개편 시안 구조). 모두 data/·content/ 에서 자동으로 채워요. ──
  const F = id => cfg.fields.find(f => f.id === id) || {};
  // 시험일정: 기사·산업기사 정기 회차 중 아직 끝나지 않은 가장 가까운 일정 (schedule-manual.json 보충 포함)
  const schApi = fs.existsSync('data/schedule.json') ? JSON.parse(fs.readFileSync('data/schedule.json', 'utf8')) : { rounds: [] };
  const schMan = fs.existsSync('data/schedule-manual.json') ? JSON.parse(fs.readFileSync('data/schedule-manual.json', 'utf8')) : { rounds: [] };
  const apiDesc = new Set(schApi.rounds.map(r => r.description));
  const engRounds = [...schApi.rounds, ...schMan.rounds.filter(r => !apiDesc.has(r.description))]
    .filter(r => r.qualgbCd === 'T' && /기사 \(/.test(r.description) && !/기능|기술사/.test(r.description));
  const kst = new Date(NOW + 9 * 3600e3);
  const today = kst.toISOString().slice(0, 10).replace(/-/g, '');
  const DD = s => new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
  const md = s => `${+s.slice(4, 6)}월 ${+s.slice(6, 8)}일(${'일월화수목금토'[DD(s).getDay()]})`;
  const ev = engRounds.flatMap(r => [
    ['필기 원서접수', r.docReg?.[0]?.[0], r.docReg?.[0]?.[1]], ['필기시험', r.docExamStartDt, r.docExamEndDt], ['필기 합격자 발표', r.docPassDt],
    ['실기 원서접수', r.pracReg?.[0]?.[0], r.pracReg?.[0]?.[1]], ['실기시험', r.pracExamStartDt, r.pracExamEndDt], ['최종 합격자 발표', r.pracPassDt],
  ].filter(([, a]) => a).map(([t, a, b]) => ({ r, t, a, b: b || a }))).filter(e => e.b >= today).sort((x, y) => x.a.localeCompare(y.a));
  const nextEv = ev[0];
  const examYear = nextEv ? nextEv.r.implYy : String(kst.getUTCFullYear() + (kst.getUTCMonth() >= 9 ? 1 : 0));
  // 히어로 슬라이드: 분야(data/certs.json fields) 순서대로, 사진은 assets/home/<분야 id>.webp
  const SLIDES = cfg.fields.map((f, i) => {
    const items = cfg.certs.filter(c => c.field === f.id);
    return `<article class="slide${i ? '' : ' active'}" aria-roledescription="슬라이드" aria-label="${i + 1} / ${cfg.fields.length} ${esc(f.name)}"${i ? ' aria-hidden="true"' : ''}><div class="slide-art"><img src="./assets/home/${f.id}.webp" alt="" width="1800" height="595"${i ? ' loading="lazy"' : ' fetchpriority="high"'} decoding="async"></div><div class="slide-copy"><span class="kicker">${examYear} 자격증 준비</span><h2>${esc(f.name)} 분야의<br>새로운 시작</h2><p>응시자격부터 시험 준비까지, ${NAME}와 함께.</p><div class="chips">${items.map(c => `<a href="${certUrl('./', c)}">${esc(c.name)}</a>`).join('')}</div><a class="hb hb-primary" href="./certs/#${f.id}">${esc(f.name)} 자격증 자세히 보기</a></div></article>`;
  }).join('\n');
  const SLIDE_TABS = cfg.fields.map((f, i) => `<button type="button" aria-current="${!i}">${esc(f.name)}</button>`).join('');
  // 지금 확인해야 할 일정: 상단 고정 공지(분류별 최신 1개씩, 최대 2개) + 다가오는 기사 시험일정
  const noticeParts = t => { const m = String(t).match(/^\s*\[([^\]]+)\]\s*(.*)$/); const rest = (m ? m[2] : t).replace(/^그대로 따라 하면 되는\s*/, ''); return { pre: m ? m[1] : '', rest }; };
  const pickCats = new Set();
  const upNotices = [...NOTICES.filter(n => n.pinned), ...NOTICES.filter(n => !n.pinned)].filter(n => n.category !== '공지' && !pickCats.has(n.category) && pickCats.add(n.category)).slice(0, 2);
  const updates = upNotices.map(n => { const p = noticeParts(n.title);
    return `<a class="update" href="./notices/${n.slug}/"><small>${esc(n.category)}${p.pre ? ' · ' + esc(p.pre) : ''}</small><h3>${esc(p.rest)}</h3><strong>자세히 보기 →</strong></a>`; });
  updates.push(nextEv
    ? `<a class="update" href="./schedule/"><small>국가기술자격 · 기사·산업기사</small><h3>${nextEv.r.implYy}년 제${nextEv.r.implSeq}회 ${nextEv.t}<br>${md(nextEv.a)}${nextEv.b !== nextEv.a ? ` ~ ${md(nextEv.b)}` : ''}</h3><strong>시험일정 전체 →</strong></a>`
    : `<a class="update" href="./schedule/"><small>국가기술자격 · 기사·산업기사</small><h3>${examYear}년 기사·산업기사<br>정기 시험일정</h3><strong>시험일정 전체 →</strong></a>`);
  // 분야별 자격증
  const CATS = cfg.fields.map(f => { const items = cfg.certs.filter(c => c.field === f.id);
    return `<div class="cat"><h3><a href="./certs/#${f.id}">${esc(f.name)}</a><span>${items.length}개</span></h3>${items.map(c => `<a href="${certUrl('./', c)}">${esc(c.name)}</a>`).join('')}</div>`; }).join('');
  // 주요 자격증 준비: 아래 목록의 순서대로 카드가 나와요. 최근 합격률은 data/stats.json·manual-stats.json 에서.
  const FEATURED = ['industrial-safety-engineer', 'electrical-engineer', 'fire-protection-engineer-electrical', 'information-processing-engineer'];
  const COURSES = FEATURED.map(s => cfg.certs.find(c => c.slug === s)).filter(Boolean).map(c => {
    const f = F(c.field), s = statOf(c);
    const line = s ? `${s.lastL} 합격률 ${s.k1} <b>${s.last.written.passRate}%</b> · ${s.k2} <b>${s.last.practical.passRate}%</b>` : '시험정보 · 합격률 · 응시자격';
    return `<a class="course" href="${certUrl('./', c)}"><img src="./assets/home/${f.id}.webp" alt="" width="1800" height="595" loading="lazy" decoding="async"><div><small style="color:${f.color}">${esc(f.name)}</small><h3>${esc(c.name)}</h3><p>${line}</p><strong>자격증 정보 확인 →</strong></div></a>`;
  }).join('');
  // 멘토: data/managers.json
  const MENTORS = MANAGERS.map(m => `<a class="mentor" href="./managers/#${m.id}"><img src="./assets/managers/${m.id}-480.webp" alt="${esc(m.name)} 멘토" width="480" height="600" loading="lazy" decoding="async"><div><h3>${esc(m.name)} 멘토</h3><p class="role">${esc(m.title || '')}</p><p class="yrs">상담 경력 ${m.years}년</p><strong>멘토 소개 →</strong></div></a>`).join('');
  // 최신 칼럼 · 공지
  const dt = d => d.slice(2).replace(/-/g, '.');
  const COLUMN_LIST = COLUMNS.slice(0, 4).map(x => `<li><a href="./columns/${x.slug}/"><span class="t">${esc(x.title)}</span><time datetime="${x.date}">${dt(x.date)}</time></a></li>`).join('');
  const NOTICE_LIST = NOTICES.slice(0, 4).map(x => `<li><a href="./notices/${x.slug}/"><span class="tag${x.pinned ? ' pin' : ''}">${esc(x.category)}</span><span class="t">${esc(x.title)}</span><time datetime="${x.date}">${dt(x.date)}</time></a></li>`).join('');
  h = h.replaceAll('{{TITLE}}', esc(title)).replaceAll('{{FIRST_IMG}}', cfg.fields[0].id).replaceAll('{{SLIDES}}', SLIDES).replaceAll('{{SLIDE_TABS}}', SLIDE_TABS).replaceAll('{{UPDATES}}', updates.join(''))
    .replaceAll('{{CATS}}', CATS).replaceAll('{{COURSES}}', COURSES).replaceAll('{{MENTORS}}', MENTORS).replaceAll('{{COLUMN_LIST}}', COLUMN_LIST).replaceAll('{{NOTICE_LIST}}', NOTICE_LIST).replaceAll('{{HEADER}}', HEADER('./', '', undefined, 'consult/?from=header'));
  h = h.replaceAll('{{DESC}}', esc(desc)).replaceAll('{{HEAD}}', head).replaceAll('{{GNB}}', GNB('./')).replaceAll('{{MEGA_COLS}}', megaCols(R)).replaceAll('{{FOOTER}}', siteFooter('./')).replaceAll('{{KAKAO}}', esc(cfg.site.kakaoChat || '#')).replaceAll('{{CONSULT_ENDPOINT}}', String(cfg.site.consultEndpoint || '').replace(/[^A-Za-z0-9:/._\-?=&]/g, '')).replaceAll('{{ROOT}}', R === '' ? './' : R);
  // {{ROOT}}certs/ → ./certs/ 가 되므로 그대로 동작합니다.
  write('index.html', h);
}

// 2) 자격증 허브 ---------------------------------------------------------
{
  const R = '../';
  const title = '국가기술자격증 분야별 안내 | 자격 인사이트';
  const desc = `안전·전기·소방·정보통신·화학·위험물·농림 분야 ${cfg.certs.length}개 자격증의 시험 과목과 최근 합격률을 분야별로 확인하세요.`;
  const panels = cfg.fields.map((f, i) => {
    const items = cfg.certs.filter(c => c.field === f.id);
    return `<section class="panel" id="panel-${f.id}" role="tabpanel" aria-labelledby="tab-${f.id}" tabindex="0"${i ? ' hidden' : ''}>
<div class="heading"><h2>${f.name} 분야 자격증</h2><span class="muted">총 ${items.length}개 종목</span></div>
<p class="muted">${f.desc}</p>
<div class="cards">${items.map(c => {
      const s = statOf(c);
      const rate = s ? `<p class="rate">${s.lastL} 합격률 · ${s.k1} <b>${s.last.written.passRate}%</b> · ${s.k2} <b>${s.last.practical.passRate}%</b></p>` : (manual[c.slug]?.finals || []).length
        ? (r => `<p class="rate">제${r.round}회(${r.year}년) 최종 합격자 <b>${fmt(r.passed)}명</b></p>`)([...manual[c.slug].finals].sort((a, b) => b.round - a.round)[0])
        : '<p class="rate">합격률 통계 준비 중</p>';
      return `<article class="cert"><span class="type" style="color:${f.color}">${c.grade}</span><h3><a href="${certUrl(R, c)}">${c.name}</a></h3><p>${c.desc}</p>${rate}<a class="detail" href="${certUrl(R, c)}">자격증 상세보기 →</a></article>`;
    }).join('')}</div>
</section>`;
  }).join('\n');
  const html = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/certs/' })}
${crumbLd([['홈', '/'], ['자격증', '/certs/']])}
${ld({ '@context': 'https://schema.org', '@type': 'ItemList', name: '자격 인사이트 자격증 목록',
  itemListElement: cfg.certs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, url: `${SITE}/certs/${c.slug}/` })) })}
${FONT}
<link rel="stylesheet" href="${R}assets/hub.css">
${FOOTER_CSS(R)}
</head><body>
${HEADER(R, 'certs', '', 'consult/?from=header')}
<section class="hero"><div class="wrap"><div class="crumb"><a href="${R}">홈</a> › 자격증</div><h1>국가기술자격증 한눈에 보기</h1><p>안전·전기·소방부터 정보통신·위험물·농림까지, 분야별 자격증 정보를 확인하세요.</p>
<div class="categories" id="categories">${cfg.fields.map((f, i) => `<button class="category" data-i="${i}" aria-pressed="${i === 0}"><svg viewBox="0 0 24 24" fill="none" stroke="${f.color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${f.icon}</svg><strong>${f.name} 분야</strong><small>${cfg.certs.filter(c => c.field === f.id).length}개 자격증 →</small></button>`).join('')}</div></div></section>
<div class="tabbar"><div class="wrap tabs" role="tablist" aria-label="자격증 분야" id="tabs">${cfg.fields.map((f, i) => `<button role="tab" id="tab-${f.id}" aria-controls="panel-${f.id}" aria-selected="${i === 0}" tabindex="${i ? -1 : 0}" data-i="${i}">${f.name}</button>`).join('')}</div></div>
<main class="wrap">
${panels}
<div class="cta" id="consult"><div><h2>나에게 맞는 자격증은 무엇일까요?</h2><p>최종학력과 경력에 맞는 준비 방법을 무료 상담으로 확인하세요.</p></div><a class="btn" href="${R}consult/">무료 상담 신청 →</a></div>
<p class="notice">합격률은 한국산업인력공단 국가기술자격 통계(공공데이터포털, ${asOf} 조회) 기준입니다.</p>
</main>
${siteFooter(R)}
<script>
if(new URLSearchParams(location.search).has('memo'))document.body.classList.add('show-memo');
const ids=${JSON.stringify(cfg.fields.map(f => f.id))};
const cats=document.getElementById('categories'),tabs=document.getElementById('tabs');
function show(i,update=true){if(i<0||i>=ids.length)return;
  cats.querySelectorAll('button').forEach((b,j)=>b.setAttribute('aria-pressed',j===i));
  tabs.querySelectorAll('button').forEach((b,j)=>{b.setAttribute('aria-selected',j===i);b.tabIndex=j===i?0:-1});
  ids.forEach((id,j)=>document.getElementById('panel-'+id).hidden=j!==i);
  if(update)history.replaceState(null,'','#'+ids[i]);}
[cats,tabs].forEach(el=>el.addEventListener('click',e=>{const b=e.target.closest('button[data-i]');if(b)show(+b.dataset.i)}));
tabs.addEventListener('keydown',e=>{const i=+e.target.dataset.i;if(!Number.isInteger(i))return;let n;
  if(e.key==='ArrowRight')n=(i+1)%ids.length;else if(e.key==='ArrowLeft')n=(i+ids.length-1)%ids.length;else if(e.key==='Home')n=0;else if(e.key==='End')n=ids.length-1;else return;
  e.preventDefault();show(n);tabs.children[n].focus()});
const fromHash=()=>{const i=ids.indexOf(location.hash.slice(1));if(i>=0)show(i,false)};
window.addEventListener('hashchange',fromHash);fromHash();
</script>
</body></html>`;
  write('certs/index.html', html);
}

// 3) 종목 상세 -----------------------------------------------------------
for (const c of cfg.certs) {
  const R = '../../';
  const f = field(c.field), s = statOf(c), ct = c.content || {}, ready = isReady(c);
  const path = `/certs/${c.slug}/`;
  const span = s ? s.span : '';
  const title = s ? `${c.name} 시험 과목·합격 기준·합격률 (${s.lastL.replace(/\((.*)\)/, ' · $1')} 최신) | ${NAME}` : `${c.name} 시험 과목·합격 기준 | ${NAME}`;
  const desc = s
    ? `${c.name} ${s.k1}·${s.k2} 시험 과목과 합격 기준, ${span} 합격률을 정리했습니다. ${s.lastL} ${s.k1} 합격률 ${s.last.written.passRate}%, ${s.k2} ${s.last.practical.passRate}%.`
    : `${c.name}(${c.grade}) 시험 과목과 합격 기준을 정리합니다.`;

  // GEO: 첫 문단에 바로 인용할 수 있는 사실 문장
  const answer = s ? `${s.org} 통계에 따르면 <b>${s.lastL} ${c.name} ${s.k1} 합격률은 ${s.last.written.passRate}%</b>(응시 ${fmt(s.last.written.examined)}명 중 ${fmt(s.last.written.passed)}명 합격), <b>${s.k2} 합격률은 ${s.last.practical.passRate}%</b>(응시 ${fmt(s.last.practical.examined)}명 중 ${fmt(s.last.practical.passed)}명 합격)입니다. 최근 ${s.years.length}${s.unit}(${span}) 평균은 ${s.k1} ${avg(s.w.rate)}%, ${s.k2} ${avg(s.p.rate)}%입니다.` : '';

  // 요약 카드
  const card = (href, k, v, sub) => `<a href="${href}"><div><span class="k">${k}</span><div class="v">${v}</div><span class="s">${sub}</span></div></a>`;
  const cards = [];
  if (ct.written) {
    const k = ct.written.k || '필기';
    cards.push(card('#exam', k, `${ct.written.subjects.length}과목`, '객관식'));
    if (ct.written.summary !== `${ct.written.subjects.length}과목`) cards.push(card('#exam', `합격 기준 (${k})`, ct.written.summary, ct.written.summarySub));
    else cards.push(card('#exam', ct.practical ? ct.practical.label.split(' · ')[0] : '시험', ct.practical ? `${ct.practical.subjects.length}과목` : '-', ct.practical ? ct.practical.label.split(' · ')[1] || '' : ''));
  } else if (s) {
    cards.push(card('#passrate', `${s.lastL} ${s.k1} 응시자`, `${fmt(s.last.written.examined)}<small>명</small>`, `${s.firstL} ${fmt(s.first.written.examined)}명`));
    cards.push(card('#passrate', `${s.years.length}${s.unit} 평균 ${s.k1} 합격률`, `${avg(s.w.rate)}<small>%</small>`, span));
  } else {
    cards.push(card('#exam', '자격 종류', c.grade.replace('국가기술자격 · ', ''), c.grade.startsWith('국가기술') ? '국가기술자격' : '시행 기관 별도'));
    cards.push(card('#exam', '분야', f.name, c.desc));
  }
  // 합격률 대신 최종 합격자 수만 공개된 경우 (manual-stats.json 의 finals)
  const fm = manual[c.slug] || {};
  const fin = !s && (fm.finals || []).length ? [...fm.finals].sort((a, b) => b.round - a.round) : null;
  const finL = r => `제${r.round}회(${r.year}년)`;
  if (s) {
    cards.push(card('#passrate', `최근 ${s.k1} 합격률`, `${s.last.written.passRate}<small>%</small>`, `${s.lastL} · 응시 ${fmt(s.last.written.examined)}명`));
    cards.push(card('#passrate', `최근 ${s.k2} 합격률`, `${s.last.practical.passRate}<small>%</small>`, `${s.lastL} · 응시 ${fmt(s.last.practical.examined)}명`));
  } else if (fin) {
    cards.push(card('#passrate', '최근 최종 합격자', `${fmt(fin[0].passed)}<small>명</small>`, finL(fin[0])));
    cards.push(card('#passrate', fin[1] ? '직전 회차 최종 합격자' : '합격률', fin[1] ? `${fmt(fin[1].passed)}<small>명</small>` : '준비 중', fin[1] ? finL(fin[1]) : '공식 통계 확인 후 게재'));
  } else {
    cards.push(card('#passrate', '합격률', '준비 중', '공식 통계 확인 후 게재'));
    cards.push(card('#faq', '자주 묻는 질문', 'FAQ', '시험 준비 안내'));
  }

  // 시험 과목
  const box = x => `<div class="box"><h4>${esc(x.label)}</h4><ol>${x.subjects.map(t => `<li>${esc(t)}</li>`).join('')}</ol><p>합격: ${esc(x.pass)}</p></div>`;
  const exam = ct.written
    ? `${ct.examNote ? `<p class="sub">${esc(ct.examNote)}</p>` : ''}<div class="two">${box(ct.written)}${ct.practical ? box(ct.practical) : ''}</div>`
    : `<p class="sub">${c.grade}</p><div class="pending-box">${c.name}의 시험 과목과 합격 기준은 큐넷 공식 자료를 확인한 뒤 정리해 올릴 예정입니다. 그 전에는 <a href="https://www.q-net.or.kr" rel="nofollow" style="text-decoration:underline">큐넷</a>에서 최신 기준을 확인하세요.</div>`;

  // 합격률
  const passrate = s ? `<p class="answer">${answer}</p>
    <div class="seg" id="seg"><button class="on" data-k="w">${s.k1}</button><button data-k="p">${s.k2}</button></div>
    <p class="chart-title" id="ctitle">${c.name} ${s.k1} 합격률</p>
    <p class="chart-sub">점선은 ${s.years.length}${s.unit} 평균</p>
    <div class="chart" id="chart"><div class="tip" id="tip"></div></div>
    <details class="tbl"><summary>표로 보기</summary><table id="ctable"></table></details>
    <noscript><table><thead><tr><th>${s.unitName}</th><th>${s.k1} 합격률</th><th>${s.k2} 합격률</th></tr></thead><tbody>${s.labels.map((y, i) => `<tr><td>${y}</td><td>${s.w.rate[i]}%</td><td>${s.p.rate[i]}%</td></tr>`).reverse().join('')}</tbody></table></noscript>
    <p class="src">${esc(s.src)}</p>`
    : fin ? `<p class="answer">${esc(fm.finalsOrg)} 공지에 따르면 <b>${finL(fin[0])} ${c.name} 최종 합격자는 ${fmt(fin[0].passed)}명</b>입니다.${fin[1] ? ` ${finL(fin[1])}에는 ${fmt(fin[1].passed)}명이 최종 합격했습니다.` : ''}</p>
    <table><thead><tr><th>회차</th><th style="text-align:right">최종 합격자</th><th>근거</th></tr></thead><tbody>${fin.map(r => `<tr><td>${finL(r)}</td><td class="num">${fmt(r.passed)}명</td><td><a href="${esc(r.url)}" rel="nofollow" style="text-decoration:underline">최종 합격자 공지</a></td></tr>`).join('')}</tbody></table>
    <p class="src">출처: ${esc(fm.finalsOrg)} 공지사항(최종 합격자 공지), ${esc(fm.finalsFetchedAt)} 확인 · 1차·2차 응시자 수와 합격률은 공식 자료 확인 후 추가할 예정입니다.</p>`
    : `<div class="pending-box">${c.name}의 연도별 합격률은 공공데이터포털 국가기술자격 통계에 포함되어 있지 않습니다. 시행 기관의 공식 통계를 확인해 추가할 예정입니다.</div>`;

  // 관련 자격: 직접 지정 → 같은 분야 → 다른 분야 순으로 3개
  const rel = [];
  for (const r of ct.related || []) { const t = certBySlug(r.slug); if (t) rel.push({ t, why: r.why, text: r.text }); }
  for (const t of cfg.certs.filter(x => x.field === c.field && x.slug !== c.slug)) if (rel.length < 3 && !rel.some(r => r.t === t)) rel.push({ t, why: '같은 분야', text: t.desc });
  for (const t of cfg.certs.filter(x => x.field !== c.field && isReady(x))) if (rel.length < 3 && !rel.some(r => r.t === t)) rel.push({ t, why: '다른 분야', text: t.desc });
  for (const t of cfg.certs.filter(x => x.field !== c.field)) if (rel.length < 3 && !rel.some(r => r.t === t)) rel.push({ t, why: '다른 분야', text: t.desc });
  const related = rel.slice(0, 3).map(r => `<a href="${certUrl(R, r.t)}"><span class="why">${r.why}</span><b>${r.t.name}</b><span>${esc(r.text)}</span></a>`).join('');

  // FAQ: 직접 작성 + 통계로 만든 질문
  const pt = POINTS[c.slug];
  const faq = [...(ct.faq || []), ...((pt && pt.faq) || [])];
  const ptHtml = pt ? `<section id="point">
    <h2>${esc(pt.title)}</h2>
    ${(pt.body || []).map(t => `<p class="pt-p">${esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')}</p>`).join('\n    ')}
    ${(pt.tables || []).map(t => `<h3 class="pt-h">${esc(t.title)}</h3>
    <div class="pt-tbl"><table><thead><tr>${t.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(r => `<tr>${r.map((v, i) => i ? `<td>${esc(v)}</td>` : `<th scope="row">${esc(v)}</th>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${t.src ? `<p class="pt-src">출처: ${esc(t.src)}</p>` : ''}`).join('\n    ')}
  </section>` : '';
  if (s) {
    faq.push({ q: `${c.name} 합격률은 어느 정도인가요?`, a: `${s.lastL} ${s.k1} 합격률은 ${s.last.written.passRate}%, ${s.k2} 합격률은 ${s.last.practical.passRate}%입니다. 최근 ${s.years.length}${s.unit}(${span}) 평균은 ${s.k1} ${avg(s.w.rate)}%, ${s.k2} ${avg(s.p.rate)}%입니다.` });
    const d = (s.last.written.examined - s.first.written.examined) / s.first.written.examined * 100;
    faq.push({ q: `${c.name} 응시자는 ${s.unit === '년' ? '매년' : '회차마다'} 얼마나 되나요?`, a: `${s.lastL} ${s.k1} 응시자는 ${fmt(s.last.written.examined)}명으로, ${s.firstL}(${fmt(s.first.written.examined)}명)보다 ${Math.abs(d).toFixed(1)}% ${d >= 0 ? '늘었습니다' : '줄었습니다'}. 같은 ${s.unit === '년' ? '해' : '회차'} ${s.k2} 응시자는 ${fmt(s.last.practical.examined)}명입니다.` });
  }
  if (fin) faq.push({ q: `${c.name} 최종 합격자는 몇 명인가요?`, a: `${fm.finalsOrg} 공지 기준으로 ${fin.map(r => `${finL(r)} ${fmt(r.passed)}명`).join(', ')}이 최종 합격했습니다.` });
  faq.push({ q: `${c.name} 준비는 어떻게 시작하면 좋을까요?`, a: `먼저 응시자격을 갖췄는지 확인해야 합니다. 학력이나 경력이 부족하면 학점은행제로 응시자격을 갖출 수 있습니다. 자격 인사이트 무료 상담에서 현재 학력·경력에 맞는 준비 순서를 안내해 드립니다.` });

  const html = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path, index: ready, type: 'article' })}
${crumbLd([['홈', '/'], ['자격증', '/certs/'], [c.name, path]])}
${ready ? ld({ '@context': 'https://schema.org', '@type': 'Article', headline: title, description: desc, dateModified: asOf, inLanguage: 'ko-KR', author: { '@type': 'Organization', '@id': SITE + '/#org', name: NAME }, publisher: { '@type': 'Organization', '@id': SITE + '/#org', name: NAME, url: SITE + '/' }, mainEntityOfPage: SITE + encodeURI(path) }) : ''}
${ld({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(x => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })) })}
${FONT}
<link rel="stylesheet" href="${R}assets/cert.css">
${FOOTER_CSS(R)}
<style>:root{--field:${f.color};--field-soft:${f.soft}}</style>
</head>
<body>
${HEADER(R, 'certs', c.slug, `consult/?cert=${encodeURIComponent(c.name)}&from=cert-header`)}

<div class="top"><div class="wrap">
  <div class="memo"><b>① 제목 + 요약 카드</b> · build.mjs 가 data/certs.json 과 data/stats.json 으로 만든 페이지입니다. ${ready ? '본문 검수 완료 → 검색 노출(index).' : (ct.written ? '본문 초안 검수 전이라 noindex 상태입니다. 아래 항목을 확인한 뒤 data/certs.json 에서 ready:true 로 바꾸면 검색에 노출됩니다.' : '본문(과목·합격 기준·FAQ) 작성 전이라 noindex 상태입니다. data/certs.json 에 content 를 채우고 ready:true 로 바꾸면 검색에 노출됩니다.')}${(ct.review || []).length ? '<br>확인할 것: ' + ct.review.map(esc).join(' / ') : ''}</div>
  <div class="crumb"><a href="${R}">홈</a>›<a href="${R}certs/">자격증</a>›<a href="${R}certs/#${f.id}">${f.name}</a>›<span>${c.name}</span></div>
  <h1>${c.name} 시험 과목·합격 기준·합격률</h1>
  <p class="lead">${esc(ct.lead || `${c.desc} 분야의 ${c.grade.replace('국가기술자격 · ', '')} 자격입니다.`)}${s ? ` 최근 ${s.years.length}${s.unit} ${s.unitName}별 합격률을 함께 정리했습니다.` : ''}</p>
  <div class="summary">${cards.join('')}</div>
</div></div>

<div class="toc"><div class="wrap" id="toc">
  <a href="#exam" class="on">시험 과목·합격 기준</a><a href="#passrate">합격률</a>${pt ? '<a href="#point">이 자격증만의 포인트</a>' : ''}<a href="#related">관련 자격</a><a href="#faq">자주 묻는 질문</a>
</div></div>

<div class="wrap layout">
<main>
  <section id="exam">
    <div class="memo"><b>② 시험 과목·합격 기준</b> · 정보성 검색("${c.name} 과목", "과락")을 받는 섹션. data/certs.json 의 content.written / practical 로 채웁니다.</div>
    <h2>시험 과목과 합격 기준</h2>
    ${exam}
  </section>

  <section id="passrate">
    <div class="memo"><b>③ 연도별 합격률</b> · 공공데이터포털 국가기술자격 통계 API로 만든 이 페이지만의 숫자. 첫 문단은 AI 검색이 그대로 인용하기 좋은 사실 문장입니다.</div>
    <h2>${fin ? '회차별 최종 합격자' : `${s && s.unit === '회' ? '회차별' : '연도별'} 합격률`}</h2>
    ${s ? `<p class="sub">${span} · ${s.org} 통계</p>` : ''}
    ${passrate}
  </section>

  ${ptHtml}

  <section id="related">
    <div class="memo"><b>④ 관련 자격</b> · 같은 분야·상하위 등급으로 내부 링크를 걸어 크롤링 경로를 늘립니다.</div>
    <h2>함께 보는 자격</h2>
    <div class="rel">${related}</div>
  </section>

  ${(() => { const rc = COLUMNS.filter(x => x.certs.includes(c.slug)).slice(0, 4); return rc.length ? `<section id="columns">
    <h2>${c.name} 자격 칼럼</h2>
    <div class="rel">${rc.map(x => `<a href="${R}columns/${x.slug}/"><span class="why">${x.date}</span><b>${esc(x.title)}</b><span>${esc(x.description || '')}</span></a>`).join('')}</div>
  </section>` : ''; })()}

  <section id="faq" class="faq">
    <div class="memo"><b>⑤ 자주 묻는 질문</b> · 직접 쓴 질문 + 통계로 자동 생성한 질문. FAQPage 구조화 데이터로도 들어갑니다.</div>
    <h2>자주 묻는 질문</h2>
    ${faq.map(x => `<details><summary>${esc(x.q)}</summary><p>${esc(x.a)}</p></details>`).join('\n    ')}
  </section>

  <div class="bottom-cta" id="consult">
    <div><h2>${c.name} 준비, 어디서부터 할지 막막하다면</h2><p>내 상황에 맞는 준비 순서를 1:1 무료 상담으로 설계해 드려요</p></div>
    <a class="btn btn-accent" href="${R}consult/?cert=${encodeURIComponent(c.name)}&from=cert-bottom">무료 상담 신청</a>
  </div>
</main>

<aside><div class="side">
  <div class="scard dark">
    <h4>합격까지 무엇부터 할까?</h4>
    <p>지금 상황을 알려 주시면 시험 준비 순서를 무료로 설계해 드려요.</p>
    <a class="btn btn-accent" href="${R}consult/?cert=${encodeURIComponent(c.name)}&from=cert-side">무료 상담 신청</a>
  </div>
  <div class="scard">
    <h4>${f.name} 분야 자격증</h4>
    <p>${esc(f.desc)}</p>
    <a class="btn btn-line" href="${R}certs/#${f.id}">분야 전체 보기</a>
  </div>
</div></aside>
</div>

${siteFooter(R)}
${s ? `<script type="application/json" id="cert-data">${JSON.stringify({ name: c.name, years: s.years, labels: s.labels, k1: s.k1, k2: s.k2, unit: s.unit, unitName: s.unitName, w: s.w, p: s.p })}</script>` : ''}
<script src="${R}assets/cert.js" defer></script>
</body>
</html>`;
  write(`certs/${c.slug}/index.html`, html);
}

// 3-0) 응시자격 (학력별 안내 + 자가진단) ---------------------------------
{
  const R = '../';
  const ready = Boolean(cfg.site.eligibilityReady);
  const title = `기사·산업기사 응시자격 학력별 정리와 자가진단 | ${NAME}`;
  const desc = '고졸, 전문대, 4년제, 대학 중퇴, 자격·경력 보유자별로 기사·산업기사 응시자격을 한눈에 정리했습니다. 학력과 경력을 넣으면 지금 응시할 수 있는지 바로 확인할 수 있어요.';
  const gradeOf = c => c.grade.includes('산업기사') ? '산업기사' : c.grade.includes('기사') ? '기사' : null;
  const ecCerts = cfg.certs.map(c => ({ slug: c.slug, name: c.name, grade: gradeOf(c), special: !gradeOf(c), anyMajor: c.field === 'it' }));
  const opts = cfg.fields.map(f => `<optgroup label="${f.name}">${cfg.certs.filter(c => c.field === f.id).map(c => `<option value="${c.slug}">${c.name}</option>`).join('')}</optgroup>`).join('');
  const T = { ok: t => `<span class="tag ok">${t}</span>`, wait: t => `<span class="tag wait">${t}</span>`, no: t => `<span class="tag no">${t}</span>` };
  const eduCards = [
    ['고등학교 졸업', `${T.no('학력만으론 불가')} 실무 4년`, `${T.no('학력만으론 불가')} 실무 2년`, '기사 106학점 · 산업기사 41학점을 채우면 응시할 수 있어요.'],
    ['2년제 전문대 졸업(예정)', `${T.wait('관련학과')} 졸업 후 실무 2년`, `${T.ok('바로 가능')} 관련학과 졸업(예정)`, '졸업 학점은 최대 80학점 인정 → 기사는 약 26학점만 추가'],
    ['3년제 전문대 졸업(예정)', `${T.wait('관련학과')} 졸업 후 실무 1년`, `${T.ok('바로 가능')} 관련학과 졸업(예정)`, '졸업 학점은 최대 120학점 인정 → 기사는 의무 18학점만 추가'],
    ['4년제 대학 졸업(예정)', `${T.ok('바로 가능')} 관련학과 졸업(예정)`, `${T.ok('바로 가능')} 관련학과 졸업(예정)`, '비전공이면 관련 전공으로 학습자 등록 후 타전공 약 48학점'],
    ['대학 재학·중퇴', `${T.wait('학점 따라')} 106학점 이상 인정 시`, `${T.wait('학점 따라')} 41학점 이상 인정 시`, '이수 학점을 옮겨 인정(4년제 중퇴 최대 140학점) → 부족분만 추가'],
    ['자격증·경력 보유', '산업기사 + 실무 1년 · 기능사 + 실무 3년 · 다른 기사 보유', '기능사 + 실무 1년 · 다른 산업기사 이상 보유', '실무 경력은 응시하려는 종목과 동일·유사한 직무분야여야 해요.'],
  ].map(([h, eng, ind, bank]) => `<div class="edu"><h3>${h}</h3><dl><dt>기사</dt><dd>${eng}</dd><dt>산업기사</dt><dd>${ind}</dd></dl><div class="bank"><b>학점은행제</b> · ${bank}</div></div>`).join('');
  const faq = [
    ['비전공 4년제 졸업자도 기사에 응시할 수 있나요?', '학력으로 응시하려면 원칙적으로 응시 종목의 관련학과여야 합니다. 비전공자는 학점은행제에서 관련 전공으로 학습자 등록을 하고 타전공 학점(약 48학점)을 이수해 응시자격을 갖추는 방법이 많이 쓰입니다. 정보처리 분야 자격은 학과 제한 없이 응시할 수 있다고 안내됩니다.'],
    ['고졸인데 기사 시험을 볼 수 있나요?', '동일·유사 분야 실무 4년이 없다면 학점은행제로 106학점을 인정받아 응시자격을 갖출 수 있습니다. 산업기사는 41학점이면 됩니다.'],
    ['학점은행제 106학점에서 의무 18학점은 무엇인가요?', '106학점 가운데 대학에서 받은 학점을 옮겨 인정받은 학점 외에, 학점은행제 수업·자격증·독학학위제 등으로 새로 인정받은 학점이 18학점 이상 포함되어야 한다는 기준입니다.'],
    ['졸업예정자도 응시할 수 있나요?', '관련학과 대학(4년제) 또는 전문대 졸업예정자는 졸업 전에도 응시할 수 있습니다. 졸업예정자 인정 기준은 학교와 학년에 따라 다르니 큐넷에서 확인하세요.'],
    ['경력은 어떻게 인정받나요?', '응시하려는 종목과 동일·유사한 직무분야에서 일한 기간만 인정됩니다. 경력증명서 등 서류로 증명해야 하며, 직무분야 인정 여부는 시행 기관이 판단합니다.'],
  ];
  const review = (cfg.site.eligibilityReview || []).map(esc).join(' / ');
  write('eligibility/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/eligibility/', index: ready, type: 'article' })}
${crumbLd([['홈', '/'], ['응시자격', '/eligibility/']])}
${ld({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) })}
${FONT}
<link rel="stylesheet" href="${R}assets/hub.css">
${FOOTER_CSS(R)}
<link rel="stylesheet" href="${R}assets/elig.css">
</head><body>
${HEADER(R, 'eligibility', '', 'consult/?from=header')}
<section class="hero"><div class="wrap">
  <div class="memo"><b>응시자격 페이지</b> · ${ready ? '검수 완료 → 검색 노출(index).' : '검수 전이라 noindex 상태입니다. 아래 항목을 팀에서 확인한 뒤 data/certs.json 의 site.eligibilityReady 를 true 로 바꾸면 검색에 노출됩니다.'}<br>확인할 것: ${review}</div>
  <div class="crumb"><a href="${R}">홈</a> › 응시자격</div>
  <h1>기사·산업기사 응시자격, 학력별로 한눈에</h1>
  <p>내 학력과 경력으로 지금 응시할 수 있는지, 부족하다면 무엇을 채우면 되는지 확인하세요.</p>
  <div class="jump"><a class="primary" href="#check">30초 자가진단</a><a href="#by-edu">학력별 정리</a><a href="#bank">학점은행제로 만들기</a></div>
</div></section>
<main class="wrap">

<section class="el-sec ec" id="check">
  <h2>응시자격 자가진단</h2>
  <p class="sub">목표 자격과 지금 상황을 고르면 바로 결과를 알려 드려요. 입력한 내용은 어디에도 저장되지 않아요.</p>
  <form id="ec">
    <div><label for="ec-cert">목표 자격</label><select id="ec-cert" name="cert">${opts}</select></div>
    <div id="ec-main-edu"><label for="ec-edu">최종 학력</label><select id="ec-edu" name="edu"><option value="hs">고등학교 졸업 이하</option><option value="c2">2년제 전문대 졸업(예정)</option><option value="c3">3년제 전문대 졸업(예정)</option><option value="u4">4년제 대학 졸업(예정)</option><option value="drop">대학 재학·중퇴</option></select></div>
    <div><label for="ec-held">보유 자격(동일·유사 분야)</label><select id="ec-held" name="held"><option value="none">없음</option><option value="craft">기능사</option><option value="ind">산업기사</option><option value="eng">기사 이상</option></select></div>
    <div class="full" id="ec-major" hidden><label>전공이 목표 자격의 관련학과인가요?</label><div class="seg3"><label><input type="radio" name="major" value="y"> 예</label><label><input type="radio" name="major" value="n"> 아니요</label><label><input type="radio" name="major" value="?" checked> 잘 모르겠어요</label></div><p class="hint">정보처리기사는 학과 제한 없이 판단해요.</p></div>
    <div><label for="ec-exp">동일·유사 분야 실무 경력(년)</label><input id="ec-exp" name="exp" type="number" min="0" max="40" step="1" value="0" inputmode="numeric"></div>
    <div><label for="ec-credits">학점은행제 인정 학점</label><input id="ec-credits" name="credits" type="number" min="0" max="300" step="1" value="0" inputmode="numeric"><p class="hint">없으면 0</p></div>
    <div id="ec-main"></div>
    <p class="full hint" id="ec-special" hidden>나무의사·소방시설관리사는 국가전문자격이라 응시 요건이 달라요. 진단하기를 누르면 확인 방법을 알려 드려요.</p>
    <button class="btn" type="submit">진단하기</button>
  </form>
  <div id="ec-out" hidden aria-live="polite"></div>
  <p class="src-note">국가기술자격 응시자격의 일반 기준으로 판단한 결과예요. 관련학과·동일 직무분야 인정 여부는 원서 접수 전 <a href="https://www.q-net.or.kr" rel="nofollow" style="text-decoration:underline">큐넷</a>에서 꼭 확인하세요.</p>
</section>

<section class="el-sec" id="by-edu">
  <h2>학력별 응시자격 한눈에 보기</h2>
  <p class="sub">학력만으로 응시할 수 있는지, 부족하면 학점은행제로 얼마나 채우면 되는지 정리했어요.</p>
  <div class="edu-grid">${eduCards}</div>
</section>

<section class="el-sec" id="by-cert">
  <h2>자격증·경력으로 응시하기</h2>
  <p class="sub">학력과 관계없이 보유 자격과 실무 경력으로도 응시할 수 있어요. 경력은 응시 종목과 동일·유사한 직무분야만 인정돼요.</p>
  <table class="el-table"><thead><tr><th>지금 상황</th><th>기사</th><th>산업기사</th></tr></thead><tbody>
    <tr><td>자격증 없음</td><td>실무 4년</td><td>실무 2년</td></tr>
    <tr><td>기능사 보유</td><td>취득 후 실무 3년</td><td>취득 후 실무 1년</td></tr>
    <tr><td>산업기사 보유</td><td>취득 후 실무 1년</td><td>바로 가능(동일·유사 분야 다른 종목)</td></tr>
    <tr><td>기사 보유</td><td>바로 가능(동일·유사 분야 다른 종목)</td><td>바로 가능</td></tr>
  </tbody></table>
</section>

<section class="el-sec" id="bank">
  <h2>학점은행제로 응시자격 만들기</h2>
  <p class="sub">학력이나 경력이 부족해도 학점은행제로 학점을 인정받으면 대학 졸업자와 같은 응시자격을 갖출 수 있어요.</p>
  <ol class="el-steps">
    <li><b>필요 학점 확인</b>기사는 106학점, 산업기사는 41학점이에요. 기사 106학점에는 새로 인정받은 학점(의무 18학점)이 포함되어야 해요.</li>
    <li><b>관련 전공으로 학습자 등록</b>목표 자격의 관련 전공으로 학습자 등록을 해요. 듣는 과목은 전공과 달라도 되는 경우가 많아요.</li>
    <li><b>기존 학점 옮기기</b>전문대·대학 이수 학점, 자격증 학점을 옮겨 인정받아요. 2년제 최대 80학점, 3년제 최대 120학점, 4년제 중퇴 최대 140학점까지 인정돼요.</li>
    <li><b>부족한 학점 채우고 학점인정 신청</b>온라인 수업·자격증·독학학위제로 부족분을 채우고, 1·4·7·10월 학점인정 신청 기간에 신청해요. 목표 시험 접수 전에 끝내야 해요.</li>
  </ol>
  <p class="src-note">학점 계산과 과목 구성은 사람마다 달라요. <a href="${R}consult/" style="text-decoration:underline">무료 상담</a>에서 지금 학점으로 가장 빠른 방법을 계산해 드려요.</p>
</section>

<section class="el-sec" id="special">
  <h2>국가전문자격은 요건이 달라요</h2>
  <p class="sub">아래 자격은 기사·산업기사 기준이 아니라 각 자격법의 별도 요건을 따라요.</p>
  <table class="el-table"><tbody>
    <tr><th>소방시설관리사</th><td>소방 관련 자격·학력·경력 요건이 있고, 2027년부터 응시자격이 개편돼요(소방설비기사 보유 시 경력 없이 응시 가능 예정). <a href="${R}certs/fire-facility-manager/" style="text-decoration:underline">자세히 보기</a></td></tr>
    <tr><th>나무의사</th><td>관련 학위·자격·경력을 갖춘 뒤 나무의사 양성기관 교육을 이수해야 응시할 수 있어요. <a href="${R}certs/tree-doctor/" style="text-decoration:underline">자세히 보기</a></td></tr>
  </tbody></table>
</section>

<section class="el-sec faq" id="faq">
  <h2>자주 묻는 질문</h2>
  ${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n  ')}
</section>

<div class="cta"><div><h2>내 학력으로 가장 빠른 방법이 궁금하다면</h2><p>학력·경력·보유 학점을 알려 주시면 응시자격을 갖추는 순서를 무료로 설계해 드려요.</p></div><a class="btn" href="${R}consult/">무료 상담 신청 →</a></div>
</main>
${siteFooter(R)}
<script type="application/json" id="elig-certs">${JSON.stringify(ecCerts)}</script>
<script src="${R}assets/elig.js" defer></script>
</body></html>`);
}

// 3-0b) 선임 기준 (관리자별 기준표 + 자가진단) ---------------------------
{
  const R = '../';
  const ready = Boolean(cfg.site.appointReady);
  const title = `안전관리자·전기·소방·위험물 안전관리자 선임 기준과 자격 | ${NAME}`;
  const desc = '안전관리자, 전기안전관리자, 소방안전관리자, 위험물안전관리자를 누가, 몇 명 선임해야 하는지 법령 기준표로 정리했습니다. 내 자격증으로 어디에 선임될 수 있는지 바로 확인해 보세요.';
  const certOpts = cfg.fields.map(f => `<optgroup label="${f.name}">${cfg.certs.filter(c => c.field === f.id).map(c => `<option value="${c.slug}">${c.name}</option>`).join('')}</optgroup>`).join('');
  const link = (slug, t) => `<a href="${R}certs/${slug}/" style="text-decoration:underline">${t}</a>`;
  const faq = [
    ['안전관리자는 몇 명부터 선임해야 하나요?', '대부분 업종은 상시근로자 50명 이상이면 1명 이상을 선임해야 합니다. 주요 제조업 등은 500명 이상, 그 밖의 업종은 1,000명 이상이면 2명 이상입니다. 건설업은 공사금액 50억 원 이상부터 선임 대상이며, 금액이 커질수록 인원이 늘어납니다.'],
    ['산업안전산업기사로도 안전관리자가 될 수 있나요?', '네. 산업안전산업기사 이상 자격자는 안전관리자로 선임될 수 있습니다. 다만 상시근로자 500명 이상인 주요 제조업 등에서는 반드시 포함해야 하는 1명을 산업안전산업기사로 채울 수 없어 산업안전기사 이상 등이 필요합니다.'],
    ['전기산업기사로 전기안전관리자가 될 수 있나요?', '전압 10만V 미만이고 용량 1,500kW 미만인 설비는 경력 없이 가능합니다. 2,000kW 미만은 취득 후 실무 2년, 10만V 미만 모든 용량은 실무 4년이 필요합니다.'],
    ['소방설비기사를 따면 소방안전관리자가 되나요?', '소방설비기사 또는 소방설비산업기사 자격이 있으면 1급 소방안전관리자 자격증을 발급받을 수 있고, 1급 이하 대상물에 선임될 수 있습니다. 특급은 1급 대상물 근무 경력(기사 5년, 산업기사 7년)이 더 필요합니다.'],
    ['위험물산업기사는 어디에 선임되나요?', '위험물산업기사는 규모 제한 없이 모든 제조소·저장소·취급소의 위험물안전관리자로 선임될 수 있고, 2급 소방안전관리자 자격증도 발급받을 수 있습니다.'],
  ];
  const review = (cfg.site.appointReview || []).map(esc).join(' / ');
  write('appointment/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/appointment/', index: ready, type: 'article' })}
${crumbLd([['홈', '/'], ['선임 기준', '/appointment/']])}
${ld({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) })}
${FONT}
<link rel="stylesheet" href="${R}assets/hub.css">
${FOOTER_CSS(R)}
<link rel="stylesheet" href="${R}assets/elig.css">
<link rel="stylesheet" href="${R}assets/appoint.css">
</head><body>
${HEADER(R, 'appointment', '', 'consult/?from=header')}
<section class="hero"><div class="wrap">
  <div class="memo"><b>선임 기준 페이지</b> · ${ready ? '검수 완료 → 검색 노출(index).' : '검수 전이라 noindex 상태입니다. 아래 항목을 확인한 뒤 data/certs.json 의 site.appointReady 를 true 로 바꾸면 검색에 노출됩니다.'}<br>확인할 것: ${review}</div>
  <div class="crumb"><a href="${R}">홈</a> › 선임 기준</div>
  <h1>안전관리자 선임 기준, 자격증별로 한눈에</h1>
  <p>사업장이 꼭 두어야 하는 관리자와 그 자격을 법령 기준표로 정리했어요. 내 자격증으로 어디에 선임될 수 있는지도 바로 확인해 보세요.</p>
  <div class="jump"><a class="primary" href="#check">자가진단</a><a href="#safety">안전관리자</a><a href="#electric">전기</a><a href="#fire">소방</a><a href="#hazmat">위험물</a></div>
</div></section>
<main class="wrap">

<section class="el-sec ec" id="check">
  <h2>선임 자가진단</h2>
  <p class="sub">자격증을 준비하는 분은 왼쪽, 사업장 담당자는 오른쪽 탭을 이용하세요. 입력한 내용은 저장되지 않아요.</p>
  <div class="ap-tabs" role="tablist"><button type="button" role="tab" aria-selected="true" data-pane="ap-p1">내 자격증으로 어디에 선임될까?</button><button type="button" role="tab" aria-selected="false" data-pane="ap-p2">우리 사업장은 몇 명 필요할까?</button></div>
  <div class="ap-pane" id="ap-p1">
    <form id="ap1">
      <div><label for="ap-cert">보유(또는 준비 중인) 자격</label><select id="ap-cert" name="cert">${certOpts}</select></div>
      <div><label for="ap-exp">취득 후 관련 실무 경력(년)</label><input id="ap-exp" name="exp" type="number" min="0" max="40" value="0" inputmode="numeric"><p class="hint">소방은 1급 대상물 소방안전관리자 근무 경력</p></div>
      <div class="btn-cell"><label aria-hidden="true">&nbsp;</label><button class="btn" type="submit">확인하기</button></div>
    </form>
    <div id="ap1-out" hidden aria-live="polite"></div>
  </div>
  <div class="ap-pane" id="ap-p2" hidden>
    <form id="ap2">
      <div><label for="ap-ind">업종</label><select id="ap-ind" name="ind">
        <option value="mfg">주요 제조업·운수창고·발전업 등 (별표 3 제1~27호)</option>
        <option value="svc">그 밖의 업종: 농림어업·도소매·숙박·통신 등 (제28~46호)</option>
        <option value="svc100">부동산업(부동산 관리업 제외)·사진처리업</option>
        <option value="con">건설업</option></select></div>
      <div class="w-people"><label for="ap-people">상시근로자 수(명)</label><input id="ap-people" name="people" type="number" min="0" value="50" inputmode="numeric"></div>
      <div class="w-amount" hidden><label for="ap-amount">공사금액(억 원)</label><input id="ap-amount" name="amount" type="number" min="0" value="100" inputmode="numeric"><div class="chk" style="margin-top:8px"><label><input type="checkbox" name="sub"> 관계수급인</label><label><input type="checkbox" name="civil"> 토목공사업</label></div></div>
      <div class="btn-cell"><label aria-hidden="true">&nbsp;</label><button class="btn" type="submit">계산하기</button></div>
    </form>
    <div id="ap2-out" hidden aria-live="polite"></div>
  </div>
</section>

<section class="el-sec">
  <h2>꼭 두어야 하는 관리자 4가지</h2>
  <p class="sub">자격증마다 선임될 수 있는 관리자가 달라요. 눌러서 기준표로 이동하세요.</p>
  <div class="mgr-grid">
    <a class="mgr" href="#safety"><b>안전관리자</b><span>산업안전보건법 · 상시근로자 50명 이상, 건설 50억 원 이상</span><em>산업안전·건설안전 (산업)기사</em></a>
    <a class="mgr" href="#electric"><b>전기안전관리자</b><span>전기안전관리법 · 전기설비 전압·용량별</span><em>전기기사·전기산업기사</em></a>
    <a class="mgr" href="#fire"><b>소방안전관리자</b><span>화재예방법 · 건물 등급(특급~3급)별</span><em>소방설비(산업)기사·소방시설관리사</em></a>
    <a class="mgr" href="#hazmat"><b>위험물안전관리자</b><span>위험물안전관리법 · 제조소·저장소·취급소</span><em>위험물산업기사</em></a>
  </div>
</section>

<section class="el-sec" id="safety">
  <h2>안전관리자 (산업안전보건법)</h2>
  <p class="sub">${link('industrial-safety-engineer', '산업안전기사')}·${link('industrial-safety-industrial-engineer', '산업안전산업기사')}, ${link('construction-safety-engineer', '건설안전기사')}·${link('construction-safety-industrial-engineer', '건설안전산업기사')} 보유자가 주로 선임돼요. 건설안전 자격은 주요 제조업(별표 3 제1~27호)에서는 선임 대상에서 빠져요.</p>
  <h3>업종·규모별 선임 인원</h3>
  <table class="el-table"><thead><tr><th>업종</th><th>규모</th><th>인원</th><th>꼭 포함해야 하는 사람</th></tr></thead><tbody>
    <tr><td rowspan="2">주요 제조업·운수창고·발전업 등 (제1~27호)</td><td>상시근로자 50~499명</td><td>1명 이상</td><td>-</td></tr>
    <tr><td>500명 이상</td><td>2명 이상</td><td>산업안전지도사·산업안전기사 이상 등 1명 이상 (산업안전산업기사 제외)</td></tr>
    <tr><td rowspan="2">그 밖의 업종 (제28~46호)</td><td>50~999명 (부동산·사진처리업 100~999명)</td><td>1명 이상</td><td>-</td></tr>
    <tr><td>1,000명 이상</td><td>2명 이상</td><td>산업안전지도사·산업안전산업기사 이상 등 1명 이상</td></tr>
    <tr><td rowspan="5">건설업</td><td>공사금액 50억~800억 원 (관계수급인 100억 원~)</td><td>1명 이상</td><td>-</td></tr>
    <tr><td>800억~1,500억 원</td><td>2명 이상</td><td>산업안전·건설안전 산업기사 이상 등 1명 이상</td></tr>
    <tr><td>1,500억~3,000억 원</td><td>3~4명 이상</td><td>산업안전지도사등 1명 이상</td></tr>
    <tr><td>3,000억~1조 원</td><td>5~10명 이상</td><td>산업안전지도사등 2~3명 이상</td></tr>
    <tr><td>1조 원 이상</td><td>11명 이상 (2천억 원마다 1명 추가)</td><td>산업안전지도사등 3명 이상</td></tr>
  </tbody></table>
  <p class="src-note">"산업안전지도사등"은 산업안전지도사·건설안전기술사와, 건설안전기사·산업안전기사 취득 후 건설안전 업무 7년 이상, 건설안전산업기사·산업안전산업기사 취득 후 10년 이상인 사람을 말해요. 건설 현장은 공사 시작·종료 전 각 15% 기간에 인원 기준이 낮아져요. 출처: 산업안전보건법 시행령 별표 3(개정 2024. 6. 25.)</p>
</section>

<section class="el-sec" id="electric">
  <h2>전기안전관리자 (전기안전관리법)</h2>
  <p class="sub">${link('electrical-engineer', '전기기사')}·${link('electrical-industrial-engineer', '전기산업기사')} 보유자가 설비의 전압·용량과 실무 경력에 따라 선임돼요. 전기공사기사·전기공사산업기사는 이 기준에 포함되지 않아요.</p>
  <table class="el-table"><thead><tr><th>전기수용설비 규모</th><th>전기기사·전기기능장</th><th>전기산업기사</th></tr></thead><tbody>
    <tr><td>모든 전기설비</td><td>취득 후 실무 2년 (또는 전기·안전관리 기술사)</td><td>-</td></tr>
    <tr><td>전압 10만V 미만</td><td>취득 후 실무 2년</td><td>취득 후 실무 4년</td></tr>
    <tr><td>10만V 미만, 2,000kW 미만</td><td>취득 후 실무 1년</td><td>취득 후 실무 2년</td></tr>
    <tr><td>10만V 미만, 1,500kW 미만</td><td>경력 없이 가능</td><td>경력 없이 가능</td></tr>
  </tbody></table>
  <p class="src-note">용량 5천kW 이상은 안전관리보조원(기능사 이상 또는 같은 분야 5년 경력)이 추가로 필요해요. 발전설비·송변전설비도 기준이 같아요. 출처: 전기안전관리법 시행규칙 별표 8(개정 2022. 4. 22., 시행 2023. 4. 23.)</p>
</section>

<section class="el-sec" id="fire">
  <h2>소방안전관리자 (화재예방법)</h2>
  <p class="sub">건물 등급에 맞는 소방안전관리자 자격증을 발급받은 사람을 선임해요. ${link('fire-protection-engineer-mechanical', '소방설비기사')}·산업기사는 1급, ${link('fire-facility-manager', '소방시설관리사')}는 특급 자격증 발급 대상이에요.</p>
  <table class="el-table"><thead><tr><th>등급</th><th>대상 건물 (예시)</th><th>국가기술자격으로 선임되는 경우</th></tr></thead><tbody>
    <tr><td>특급</td><td>50층 이상·200m 이상 아파트, 30층 이상·120m 이상 건물, 연면적 10만㎡ 이상</td><td>소방기술사·소방시설관리사, 소방설비기사+1급 근무 5년, 소방설비산업기사+1급 근무 7년</td></tr>
    <tr><td>1급</td><td>30층 이상·120m 이상 아파트, 연면적 1만5천㎡ 이상, 11층 이상 건물, 가연성 가스 1천톤 이상</td><td>소방설비기사 또는 소방설비산업기사</td></tr>
    <tr><td>2급</td><td>옥내소화전·스프링클러 설치 대상, 가연성 가스 100~1천톤, 지하구, 해당 공동주택 등</td><td>위험물기능장·위험물산업기사·위험물기능사</td></tr>
    <tr><td>3급</td><td>간이스프링클러·자동화재탐지설비 설치 대상</td><td>상위 등급 자격증 보유자 또는 3급 시험 합격자</td></tr>
  </tbody></table>
  <p class="src-note">국가기술자격 외에 소방공무원 경력이나 소방청장이 실시하는 등급별 시험 합격으로도 자격증을 받을 수 있어요. 출처: 화재의 예방 및 안전관리에 관한 법률 시행령 별표 4(개정 2024. 5. 7.)</p>
</section>

<section class="el-sec" id="hazmat">
  <h2>위험물안전관리자 (위험물안전관리법)</h2>
  <p class="sub">${link('hazardous-materials-industrial-engineer', '위험물산업기사')}는 규모 제한 없이 모든 제조소·저장소·취급소에 선임될 수 있어요.</p>
  <table class="el-table"><thead><tr><th>시설 규모</th><th>선임 가능 자격</th></tr></thead><tbody>
    <tr><td>제4류 위험물만 지정수량 5배 이하로 취급하는 제조소, 주유취급소, 소규모 저장소·일반취급소 등</td><td>위험물기능장·위험물산업기사·위험물기능사·안전관리자교육이수자·소방공무원경력자</td></tr>
    <tr><td>그 밖의 모든 제조소·저장소·취급소</td><td>위험물기능장·위험물산업기사, 또는 실무 2년 이상인 위험물기능사</td></tr>
  </tbody></table>
  <p class="src-note">위험물기능사의 실무경력은 위험물안전관리자로 선임되거나 보조한 기간이에요. 출처: 위험물안전관리법 시행령 별표 6</p>
</section>

<section class="el-sec faq" id="faq">
  <h2>자주 묻는 질문</h2>
  ${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n  ')}
</section>

<div class="cta"><div><h2>선임에 필요한 자격, 어떻게 준비할지 막막하다면</h2><p>응시자격부터 필기·실기 준비까지 무료 상담으로 순서를 설계해 드려요.</p></div><a class="btn" href="${R}consult/">무료 상담 신청 →</a></div>
<p class="src-note">이 페이지는 법령 기준표를 이해하기 쉽게 요약한 것이에요. 실제 선임 전에는 국가법령정보센터의 현행 원문과 관할 기관 안내를 확인하세요.</p>
</main>
${siteFooter(R)}
<script src="${R}assets/appoint.js" defer></script>
</body></html>`);
}

// 3-0c) 시험일정 (공공데이터 시험일정 API) -----------------------------
{
  const R = '../';
  const sch = fs.existsSync('data/schedule.json') ? JSON.parse(fs.readFileSync('data/schedule.json', 'utf8')) : { rounds: [] };
  // API에 아직 없는 회차는 공식 공고로 직접 넣은 data/schedule-manual.json 에서 보충 (API에 같은 회차가 오면 자동으로 API 값 사용)
  const schMan = fs.existsSync('data/schedule-manual.json') ? JSON.parse(fs.readFileSync('data/schedule-manual.json', 'utf8')) : { rounds: [] };
  const apiDesc = new Set(sch.rounds.map(r => r.description));
  const manAdded = schMan.rounds.filter(r => !apiDesc.has(r.description)).map(r => ({ ...r, manual: true }));
  sch.rounds = [...sch.rounds, ...manAdded];
  const sAsOf = (sch.fetchedAt || '').slice(0, 10);
  const D = s => new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
  const f = s => s ? `${+s.slice(4, 6)}월 ${+s.slice(6, 8)}일(${'일월화수목금토'[D(s).getDay()]})` : '';
  const span = (a, b) => !a ? '-' : (!b || a === b) ? f(a) : `${f(a)} ~ ${f(b)}`;
  const years = [...new Set(sch.rounds.map(r => r.implYy))].sort();
  // 국가기술자격 기사(산업기사 포함) 정기 회차만
  const eng = sch.rounds.filter(r => r.qualgbCd === 'T' && /기사 \(/.test(r.description) && !/기능|기술사/.test(r.description))
    .map(r => ({ ...r, key: `${r.implYy}-${r.implSeq}`, label: `${r.implYy}년 제${r.implSeq}회 기사·산업기사` }))
    .sort((a, b) => (a.implYy + String(a.implSeq).padStart(3, '0')).localeCompare(b.implYy + String(b.implSeq).padStart(3, '0')));
  const nextYear = String(Math.max(...years.map(Number), new Date().getFullYear()));
  const hasNext = eng.some(r => r.implYy === nextYear);
  const cell = (a, b, note = '') => `<td${a ? ` data-from="${a}" data-to="${b || a}"` : ''}>${span(a, b)}${note ? `<small>${note}</small>` : ''}</td>`;
  const regCell = list => {
    if (!list || !list.length) return '<td>-</td>';
    const [main, ...extra] = list;
    return `<td data-from="${main[0]}" data-to="${main[1]}">${span(main[0], main[1])}${extra.map(e => `<small>빈자리 추가접수 ${span(e[0], e[1])}</small>`).join('')}</td>`;
  };
  const roundHtml = r => `<div class="sch-round" id="r${r.key}"><h3>${r.label}<button type="button" data-ics="${r.key}">캘린더에 추가</button></h3><table><tbody>
    <tr><th>필기 원서접수</th>${regCell(r.docReg)}</tr>
    <tr><th>필기시험</th>${cell(r.docExamStartDt, r.docExamEndDt, 'CBT 상시 방식으로 기간 중 선택한 날짜에 응시')}</tr>
    <tr><th>필기 합격자 발표</th>${cell(r.docPassDt)}</tr>
    <tr><th>실기 원서접수</th>${regCell(r.pracReg)}</tr>
    <tr><th>실기시험</th>${cell(r.pracExamStartDt, r.pracExamEndDt)}</tr>
    <tr><th>최종 합격자 발표</th>${cell(r.pracPassDt, null, r.pracPass2Dt ? `중앙채점·복합형 종목은 ${f(r.pracPass2Dt)}` : '')}</tr>
  </tbody></table>${r.manual ? `<p class="sch-src">${esc(schMan.source)} 기준 · 빈자리 추가접수 일정은 회차별 수험자 안내에서 따로 공지돼요.</p>` : ''}</div>`;
  const byYear = y => eng.filter(r => r.implYy === y);
  const title = `${eng.length ? eng[eng.length - 1].implYy : nextYear}년 기사·산업기사 시험일정 (필기·실기 접수·시험·발표) | ${NAME}`;
  const desc = `국가기술자격 기사·산업기사 회차별 필기·실기 원서접수, 시험일, 합격자 발표일을 정리했습니다. 한국산업인력공단 시험일정(공공데이터포털, ${sAsOf} 조회) 기준이며 캘린더에 바로 추가할 수 있어요.`;
  const yearBlocks = [...new Set(eng.map(r => r.implYy))].sort().reverse().map(y => `<h3 style="font-size:19px;margin:22px 0 4px">${y}년</h3>${byYear(y).map(roundHtml).join('')}`).join('');
  const clientData = eng.map(r => ({ key: r.key, label: r.label, docReg: r.docReg, docExamStartDt: r.docExamStartDt, docExamEndDt: r.docExamEndDt, docPassDt: r.docPassDt, pracReg: r.pracReg, pracExamStartDt: r.pracExamStartDt, pracExamEndDt: r.pracExamEndDt, pracPassDt: r.pracPassDt }));
  write('schedule/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/schedule/', type: 'article' })}
${crumbLd([['홈', '/'], ['시험일정', '/schedule/']])}
${ld({ '@context': 'https://schema.org', '@type': 'ItemList', name: '기사·산업기사 시험일정', itemListElement: eng.map((r, i) => ({ '@type': 'ListItem', position: i + 1, name: r.label })) })}
${FONT}
<link rel="stylesheet" href="${R}assets/hub.css">
${FOOTER_CSS(R)}
<link rel="stylesheet" href="${R}assets/elig.css">
<link rel="stylesheet" href="${R}assets/schedule.css">
</head><body>
${HEADER(R, 'schedule', '', 'consult/?from=header')}
<section class="hero"><div class="wrap">
  <div class="memo"><b>시험일정 페이지</b> · data/schedule.json(공공데이터포털 국가자격 시험일정 API)로 자동 생성. node collect.mjs → node build.mjs 로 갱신하면 새 회차가 자동으로 추가됩니다. 상태 배지(완료·진행 중·D-day)는 방문자 기기의 오늘 날짜로 계산돼요.</div>
  <div class="crumb"><a href="${R}">홈</a> › 시험일정</div>
  <h1>기사·산업기사 시험일정</h1>
  <p>회차별 필기·실기 원서접수부터 합격자 발표까지 한눈에 확인하고, 캘린더에 바로 저장하세요.</p>
  <div class="jump"><a class="primary" href="#next">다가오는 일정</a><a href="#rounds">회차별 일정</a><a href="#tips">접수 전 체크</a></div>
</div></section>
<main class="wrap">

<section class="el-sec ec" id="next">
  <h2>다가오는 일정</h2>
  <p class="sub">오늘 날짜 기준으로 가장 가까운 일정이에요.</p>
  <div class="nx-grid" id="sch-next"><p class="muted">일정을 불러오는 중이에요.</p></div>
</section>

<section class="el-sec" id="rounds">
  <h2>회차별 시험일정</h2>
  <p class="sub">기사와 산업기사는 같은 회차 일정으로 시행돼요. 출처: 한국산업인력공단 국가자격 시험일정(공공데이터포털), ${sAsOf} 조회</p>
  ${hasNext ? '' : `<div class="sch-pending"><b>${nextYear}년 기사·산업기사 일정은 아직 공고 전이에요.</b> 큐넷에 공고되면 이 페이지에 회차별로 추가돼요. 보통 연말에 다음 해 일정이 발표돼요.</div>`}
  ${yearBlocks || '<div class="sch-pending">등록된 일정이 없어요.</div>'}
</section>

<section class="el-sec" id="tips">
  <h2>원서접수 전에 꼭 확인하세요</h2>
  <ul class="tip-list">
    <li><b>응시자격:</b> 필기 합격 후 정해진 기간 안에 응시자격 서류를 내야 실기에 응시할 수 있어요. 학점은행제로 자격을 갖추는 중이라면 학점인정 신청(1·4·7·10월)이 접수 전에 끝나야 해요. <a href="${R}eligibility/" style="text-decoration:underline">응시자격 자가진단</a></li>
    <li><b>접수는 빨리:</b> 원서접수 첫날 오전에 원하는 시험장이 빠르게 마감돼요. 마감된 자리는 빈자리 추가접수 기간에 다시 열리기도 해요.</li>
    <li><b>필기 면제:</b> 필기에 합격하면 발표일부터 2년 동안 필기가 면제돼요. 이 기간 안의 실기 회차를 미리 계획하세요.</li>
    <li><b>정확한 시간·장소:</b> 접수 시간, 시험 시간, 시험장은 큐넷(q-net.or.kr) 공고에서 최종 확인하세요.</li>
  </ul>
</section>

<section class="el-sec" id="special">
  <h2>국가전문자격 일정</h2>
  <p class="sub">${link2(R, 'fire-facility-manager', '소방시설관리사')}는 한국산업인력공단, ${link2(R, 'tree-doctor', '나무의사')}는 한국산림재난안전기술공단이 연 1회 시행해요. 정확한 일정은 각 시행처 공고를 확인하세요.</p>
</section>

<div class="cta"><div><h2>목표 회차에 맞춰 준비 순서를 짜 드려요</h2><p>응시자격 확보부터 필기·실기 준비까지, 남은 기간에 맞는 계획을 무료로 상담해 드려요.</p></div><a class="btn" href="${R}consult/">무료 상담 신청 →</a></div>
</main>
${siteFooter(R)}
<script type="application/json" id="sch-data">${JSON.stringify(clientData)}</script>
<script src="${R}assets/schedule.js" defer></script>
</body></html>`);
}

// 3-0d) 취업·연봉 (분야별 진로 + 나에게 맞는 자격 찾기) ------------------
{
  const R = '../';
  const ready = Boolean(cfg.site.jobsReady);
  const title = `자격증별 취업처·진로 정리 (안전·전기·소방·IT·위험물·수목) | ${NAME}`;
  const desc = '산업안전기사, 전기기사, 소방설비기사, 정보처리기사, 위험물산업기사, 나무의사 등 자격증별로 어디에 취업하고 어떤 일을 하는지 정리했습니다. 나에게 맞는 자격도 바로 추천받아 보세요.';
  const C = cfg.certs;
  const names = f => C.filter(c => c.field === f).map(c => `<a href="${R}certs/${c.slug}/">${c.name}</a>`).join(' · ');
  const CAREER = {
    safety: { jobs: ['제조 공장·물류센터 안전관리자', '건설 현장 안전관리자(건설사·협력사)', '안전관리 대행·컨설팅 기관', '공공기관·공기업 안전 직무'], why: `상시근로자 50명 이상 사업장과 공사금액 50억 원 이상 건설 현장은 안전관리자를 법으로 선임해야 해요. 중대재해처벌법 적용이 5인 이상 사업장까지 넓어지면서 안전 인력을 찾는 곳도 늘었어요.`, link: 'safety' },
    electric: { jobs: ['빌딩·공장·병원 전기안전관리자', '전기공사업체 시공·견적', '전기 설계·감리', '발전·전력 공기업 전기직'], why: '일정 규모 이상 전기설비를 갖춘 곳은 용량에 맞는 전기안전관리자를 선임해야 해요. 시설관리 채용 공고에서 가장 자주 요구되는 자격 중 하나예요.', link: 'electric' },
    fire: { jobs: ['건물 시설관리 소방안전관리자', '소방시설 설계·시공 업체', '소방시설관리업체 점검 인력', '공공기관 시설직'], why: '11층 이상 건물이나 연면적 1만5천㎡ 이상 건물 등은 1급 소방안전관리자가 필요하고, 소방설비기사가 있으면 1급 자격증을 받을 수 있어요.', link: 'fire' },
    it: { jobs: ['소프트웨어 개발자', '정보시스템 운영·유지보수', 'SI·IT 서비스 기업', '공공기관 전산직'], why: '법정 선임 자격은 아니지만 IT 개발·운영 직무와 공공기관 전산직 채용에서 대표적으로 확인하는 자격이에요.', link: null },
    chem: { jobs: ['주유소·저장소 위험물안전관리자', '화학·제조 공장 안전·생산관리', '위험물 운송·저장 업체', '2급 소방안전관리자 겸직'], why: '위험물을 저장·취급하는 제조소·저장소·취급소는 위험물안전관리자를 선임해야 하고, 위험물산업기사는 규모 제한 없이 선임될 수 있어요.', link: 'hazmat' },
    agri: { jobs: ['나무병원(수목 진단·치료)', '아파트·공원·학교 수목 관리', '농약·방제 업체', '공공 녹지·산림 직무'], why: '생활권 수목 진료는 나무의사만 할 수 있어요. 식물보호기사는 방제 업계 취업과 나무의사 준비 경로로 많이 쓰여요.', link: null },
  };
  // 연봉: data/salary.json (임금직업포털, 분야별 대표 직업)
  const SAL = fs.existsSync('data/salary.json') ? JSON.parse(fs.readFileSync('data/salary.json', 'utf8')) : { fields: {} };
  const won = n => `${fmt(n)}만 원`;
  const payHtml = id => {
    const s = SAL.fields[id];
    if (!s) return '<p class="pending-pay">공식 임금 통계를 확인해 곧 추가할 예정이에요.</p>';
    return `<p class="pay-answer">${SAL.source} ${s.year}년 조사에서 <b>${esc(s.job)}</b>의 연봉 중위값은 <b>${won(s.p50)}</b>이에요.</p>
      <div class="pay"><div><span>하위 25%</span><b>${won(s.p25)}</b></div><div class="mid"><span>중위값</span><b>${won(s.p50)}</b></div><div><span>상위 25%</span><b>${won(s.p75)}</b></div></div>
      <p class="pay-src">출처: ${SAL.source}, ${s.year}년 조사 · 직업명 "${esc(s.job)}" 기준이며 자격증 보유자만의 연봉은 아니에요.</p>`;
  };
  const cards = cfg.fields.map(f => { const k = CAREER[f.id]; return `<section class="el-sec job-card" id="j-${f.id}" style="--field:${f.color};--field-soft:${f.soft}">
  <h2><span class="dot" style="background:${f.color}"></span>${f.name}</h2>
  <p class="certs">${names(f.id)}</p>
  <div class="job-cols">
    <div><h3>이런 곳에서 일해요</h3><ul>${k.jobs.map(j => `<li>${j}</li>`).join('')}</ul></div>
    <div><h3>수요가 꾸준한 이유</h3><p>${k.why}${k.link ? ` <a href="${R}appointment/#${k.link}">선임 기준 보기</a>` : ''}</p>
      <h3>연봉 정보</h3>${payHtml(f.id)}</div>
  </div></section>`; }).join('\n');
  const faq = [
    ['안전관리자는 어디에 취업하나요?', '상시근로자 50명 이상 제조·서비스 사업장과 공사금액 50억 원 이상 건설 현장이 안전관리자를 선임해야 합니다. 건설사·제조 공장·물류센터와 안전관리 대행기관이 대표적인 취업처입니다.'],
    ['시설관리 쪽으로 취업하려면 어떤 자격이 좋나요?', '건물 시설관리는 전기안전관리자와 소방안전관리자 선임이 필요해 전기산업기사 이상과 소방설비기사(또는 산업기사) 조합을 많이 찾습니다.'],
    ['위험물산업기사로 어디에 취업하나요?', '주유소, 위험물 저장소, 화학·제조 공장의 위험물안전관리자로 선임될 수 있고, 2급 소방안전관리자 자격증도 받을 수 있어 시설관리 분야에서도 활용됩니다.'],
  ];
  const salFaq = cfg.fields.filter(f => SAL.fields[f.id]).map(f => `${SAL.fields[f.id].job} ${won(SAL.fields[f.id].p50)}`);
  if (salFaq.length) faq.unshift(['자격증 분야별 연봉은 어느 정도인가요?', `${SAL.source} ${SAL.fields[cfg.fields.find(f => SAL.fields[f.id]).id].year}년 조사의 연봉 중위값은 ${salFaq.join(', ')}입니다. 직업 전체 기준이며 경력·지역·사업장 규모에 따라 차이가 큽니다.`]);
  const review = (cfg.site.jobsReview || []).map(esc).join(' / ');
  write('jobs/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/jobs/', index: ready, type: 'article' })}
${crumbLd([['홈', '/'], ['취업·연봉', '/jobs/']])}
${ld({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) })}
${FONT}
<link rel="stylesheet" href="${R}assets/hub.css">
${FOOTER_CSS(R)}
<link rel="stylesheet" href="${R}assets/elig.css">
<link rel="stylesheet" href="${R}assets/appoint.css">
<style>.job-card h2{display:flex;align-items:center;gap:10px}.job-card .dot{width:12px;height:12px}.job-card .certs{font-size:14px;color:var(--muted);margin:0 0 14px}.job-card .certs a{text-decoration:underline}.job-cols{display:grid;grid-template-columns:1fr 1fr;gap:18px}.job-cols h3{font-size:15.5px;margin:0 0 8px;color:var(--field)}.job-cols ul{margin:0 0 6px;padding-left:20px;font-size:14.5px;color:#384054}.job-cols li{margin:4px 0}.job-cols p{font-size:14.5px;color:#384054;margin:0 0 14px}.job-cols p a{text-decoration:underline;font-weight:700}.pay{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 8px}.pay div{background:#f3f5f9;border-radius:6px;padding:10px 12px}.pay div.mid{background:var(--field-soft);outline:1px solid var(--field)}.pay span{display:block;font-size:12.5px;color:var(--muted);font-weight:600}.pay b{font-size:17px;color:var(--ink,#1b1f29)}.pay .mid b{color:var(--field)}.pay-answer{margin:0 0 10px!important}.pay-src{font-size:12.5px!important;color:var(--muted)!important;margin:0!important}.pending-pay{border:1px dashed #cfd5e0;border-radius:6px;padding:10px 12px;background:#fafbfc;color:var(--muted)!important;font-size:13.5px!important}@media(max-width:960px){.job-cols{grid-template-columns:1fr}}</style>
</head><body>
${HEADER(R, 'jobs', '', 'consult/?from=header')}
<section class="hero"><div class="wrap">
  <div class="memo"><b>취업·연봉 페이지</b> · ${ready ? '검수 완료 → 검색 노출(index).' : '연봉 수치 추가와 검수 전이라 noindex 상태입니다. data/certs.json 의 site.jobsReady 를 true 로 바꾸면 검색에 노출됩니다.'}<br>확인할 것: ${review}</div>
  <div class="crumb"><a href="${R}">홈</a> › 취업·연봉</div>
  <h1>자격증별 취업처와 진로</h1>
  <p>자격증을 따면 어디에서 어떤 일을 하는지, 왜 꾸준히 찾는지 분야별로 정리했어요.</p>
  <div class="jump"><a class="primary" href="#find">나에게 맞는 자격 찾기</a>${cfg.fields.map(f => `<a href="#j-${f.id}">${f.name}</a>`).join('')}</div>
</div></section>
<main class="wrap">

<section class="el-sec ec" id="find">
  <h2>나에게 맞는 자격 찾기</h2>
  <p class="sub">일하고 싶은 곳과 목표를 고르면 맞는 자격을 추천해 드려요. 입력한 내용은 저장되지 않아요.</p>
  <div class="ap-pane"><form id="jf">
    <div><label for="jf-place">일하고 싶은 곳</label><select id="jf-place" name="place">
      <option value="site">제조 공장·건설 현장</option><option value="building">빌딩·병원 등 시설관리</option><option value="power">전기설비·전기공사</option><option value="office">사무실·IT 개발</option><option value="chem">화학 공장·주유소·저장소</option><option value="green">공원·아파트 수목·야외</option></select></div>
    <div><label for="jf-goal">목표</label><select id="jf-goal" name="goal">
      <option value="fast">빠르게 취업하고 싶어요</option><option value="public">공기업·공공기관에 가고 싶어요</option><option value="pro">전문 자격으로 독립하고 싶어요</option></select></div>
    <div class="btn-cell"><label aria-hidden="true">&nbsp;</label><button class="btn" type="submit">추천받기</button></div>
  </form>
  <div id="jf-out" hidden aria-live="polite"></div></div>
</section>

${cards}

<section class="el-sec faq" id="faq">
  <h2>자주 묻는 질문</h2>
  ${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n  ')}
</section>

<div class="cta"><div><h2>어떤 자격으로 시작할지 고민된다면</h2><p>학력·경력과 원하는 진로를 알려 주시면 가장 빠른 자격 조합을 무료로 설계해 드려요.</p></div><a class="btn" href="${R}consult/">무료 상담 신청 →</a></div>
</main>
${siteFooter(R)}
<script type="application/json" id="jobs-certs">${JSON.stringify(C.map(c => ({ slug: c.slug, name: c.name, desc: c.desc })))}</script>
<script src="${R}assets/jobs.js" defer></script>
</body></html>`);
}

// 3-0e) 상담 신청 랜딩 ---------------------------------------------------
{
  const R = '../';
  const title = `무료 상담 신청 · 응시자격부터 합격까지 | ${NAME}`;
  const desc = '학력·경력이 부족해도 학점은행제로 응시자격을 갖출 수 있어요. 지금 상황을 남겨 주시면 응시자격 진단, 학점 설계, 필기·실기 준비 순서를 무료로 안내해 드립니다.';
  const endpoint = String(cfg.site.consultEndpoint || '').replace(/[^A-Za-z0-9:/._\-?=&]/g, '');
  const certOpts = cfg.fields.map(f => `<optgroup label="${f.name}">${cfg.certs.filter(c => c.field === f.id).map(c => `<option value="${c.name}">${c.name}</option>`).join('')}</optgroup>`).join('') + '<option value="아직 정하지 못했어요">아직 정하지 못했어요</option>';
  const faq = [
    ['상담 비용이 있나요?', '상담은 무료예요. 응시자격 진단과 준비 순서 안내까지 비용 없이 받아 보실 수 있어요.'],
    ['언제 연락이 오나요?', '신청 내용을 확인한 뒤 남겨 주신 연락처로 연락드려요. 연락 희망 시간을 적어 주시면 맞춰서 연락드릴게요.'],
    ['응시자격이 전혀 없어도 상담할 수 있나요?', '네. 고졸이거나 비전공이어도 학점은행제로 응시자격을 갖추는 방법을 지금 학력·경력에 맞춰 안내해 드려요.'],
    ['남긴 정보는 어떻게 관리되나요?', '상담 연락에만 쓰고 상담 종료 후 1년이 지나면 파기해요. 자세한 내용은 개인정보처리방침에서 확인할 수 있어요.'],
  ];
  write('consult/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/consult/', index: false })}
${FONT}
<link rel="stylesheet" href="${R}assets/hub.css">
${FOOTER_CSS(R)}
<link rel="stylesheet" href="${R}assets/elig.css">
<style>
.cl-hero{background:linear-gradient(160deg,var(--navy),var(--navy2));color:#fff;padding:36px 0 44px}
.cl-grid{display:grid;grid-template-columns:1.05fr .95fr;gap:36px;align-items:start}
.cl-hero h1{font-size:36px;letter-spacing:-1px;margin:10px 0 10px;line-height:1.3}.cl-hero h1 em{font-style:normal;color:#ffb27f}
.cl-hero .lead{color:#c9d2e8;font-size:16px;margin:0 0 22px}
.cl-points{list-style:none;padding:0;margin:0;display:grid;gap:12px}
.cl-points li{background:rgba(255,255,255,.08);border-radius:8px;padding:14px 16px;font-size:14.5px;color:#dfe5f3}
.cl-points b{display:block;color:#fff;font-size:16px;margin-bottom:2px}
.cl-form{background:#fff;color:#1b1f29;border-radius:8px;padding:24px;box-shadow:0 18px 40px rgba(0,0,0,.25)}
.cl-form h2{margin:0 0 4px;font-size:20px}.cl-form .qs{margin:0 0 16px;color:var(--muted);font-size:13.5px}
.cl-form label{display:block;font-size:13px;font-weight:700;color:#384054;margin:12px 0 6px}
.cl-form select,.cl-form input,.cl-form textarea{width:100%;font:inherit;font-size:15px;padding:11px 12px;border:1px solid var(--line);border-radius:6px;background:#fff}
.cl-form textarea{min-height:84px;resize:vertical}
.cl-form .row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.cl-form .agree{display:flex;gap:8px;align-items:flex-start;font-weight:500;font-size:13.5px;margin-top:14px}
.cl-form .agree input{width:auto;margin-top:3px}
.cl-form .agree a{text-decoration:underline}
.cl-form .btn{width:100%;margin-top:14px;padding:14px;font-size:16px}
.cl-form .qerr{color:#c24e0c;font-size:13.5px;margin:10px 0 0}
.cl-done{text-align:center;padding:30px 10px}.cl-done b{display:block;font-size:20px;margin-bottom:6px}.cl-done p{color:var(--muted);margin:0 0 16px}
.cl-steps{counter-reset:s;list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.cl-steps li{border:1px solid var(--line);border-radius:8px;padding:16px;position:relative;font-size:14px;color:#384054}
.cl-steps li::before{counter-increment:s;content:"STEP " counter(s);display:block;font-size:12px;font-weight:800;color:var(--accent);margin-bottom:6px}
.cl-steps b{display:block;color:#1b1f29;font-size:15.5px;margin-bottom:4px}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.cl-or{display:flex;align-items:center;gap:10px;margin:14px 0 0;color:#8a91a1;font-size:13px}.cl-or::before,.cl-or::after{content:"";flex:1;height:1px;background:var(--line)}
.cl-form .cl-kakao{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;margin-top:12px;padding:13px;font-size:15.5px}
@media(max-width:960px){.cl-grid,.cl-steps{grid-template-columns:1fr}.cl-hero h1{font-size:27px}}
</style>
</head><body>
${HEADER(R, '', '', '#cf')}
<section class="cl-hero"><div class="wrap cl-grid">
  <div>
    <div class="memo"><b>상담 신청 랜딩</b> · 사이트의 모든 "무료 상담" 버튼이 이 페이지로 연결됩니다. 어느 버튼에서 왔는지는 주소의 ?from= 값으로 시트의 "신청 페이지" 칸에 남아요. 검색 노출은 하지 않아요(noindex).</div>
    <div class="crumb" style="color:#aab5d1;font-size:13px"><a href="${R}">홈</a> › 무료 상담 신청</div>
    <h1>자격증, <em>응시자격부터 합격까지</em><br>무료로 설계해 드려요</h1>
    <p class="lead">지금 학력과 경력을 남겨 주시면, 가장 빠르게 시험을 볼 수 있는 방법을 안내해 드려요.</p>
    <ul class="cl-points">
      <li><b>응시자격 진단</b>학력·경력·보유 학점으로 지금 응시할 수 있는지, 무엇이 부족한지 확인해 드려요.</li>
      <li><b>학점은행제로 응시자격 갖추기</b>부족한 학점을 계산하고 가장 빠른 과목 구성을 설계해 드려요.</li>
      <li><b>필기·실기 온라인 특강 안내</b>산업안전기사·정보처리기사 등 주요 종목은 필기·실기 특강으로 이어서 준비할 수 있어요.</li>
    </ul>
  </div>
  <div class="cl-form">
    <form id="cf" data-endpoint="${endpoint}" data-track-start="${BIZ.privacyEffective}" novalidate>
      <h2>무료 상담 신청</h2>
      <p class="qs">1분이면 충분해요. 상담은 무료예요.</p>
      <p id="cf-manager" hidden style="align-items:center;gap:10px;background:#fff7f1;border:1px solid #ffd9c2;border-radius:6px;padding:8px 12px;margin:0 0 4px;font-size:14px"></p>
      <label for="cf-cert">관심 자격</label><select id="cf-cert" name="cert">${certOpts}</select>
      <div class="row">
        <div><label for="cf-edu">최종 학력</label><select id="cf-edu" name="edu"><option>고등학교 졸업</option><option>전문대 졸업</option><option>4년제 졸업</option><option>대학 중퇴</option><option>학점은행제 진행 중</option></select></div>
        <div><label for="cf-name">이름</label><input id="cf-name" name="name" maxlength="30" placeholder="홍길동" autocomplete="name"></div>
      </div>
      <label for="cf-phone">연락처</label><input id="cf-phone" name="phone" type="tel" inputmode="numeric" maxlength="13" placeholder="010-0000-0000" autocomplete="tel" required>
      <label for="cf-time">연락 희망 시간 <span style="font-weight:500;color:var(--muted)">(선택)</span></label><select id="cf-time" name="time"><option value="">언제든 괜찮아요</option><option>오전 (9~12시)</option><option>오후 (12~18시)</option><option>저녁 (18시 이후)</option></select>
      <label for="cf-msg">궁금한 점 <span style="font-weight:500;color:var(--muted)">(선택)</span></label><textarea id="cf-msg" name="msg" maxlength="500" placeholder="예) 고졸인데 산업안전기사 응시자격을 언제 갖출 수 있을까요?"></textarea>
      <div class="hp" aria-hidden="true"><label>웹사이트<input name="website" tabindex="-1" autocomplete="off"></label></div>
      <label class="agree"><input type="checkbox" name="agree" value="Y"> <span>상담을 위한 개인정보 수집·이용에 동의합니다. 수집 항목: 이름, 연락처, 관심 자격, 최종 학력, 연락 희망 시간, 문의 내용 · 이용 목적: 상담 연락 · 보유 기간: 상담 종료 후 1년. <a href="${R}privacy/">개인정보처리방침</a></span></label>
      <p class="qerr" role="alert" hidden></p>
      <button class="btn" type="submit">무료로 확인받기</button>
      <div class="cl-or"><span>또는</span></div>
      <a class="btn btn-kakao cl-kakao" href="${esc(cfg.site.kakaoChat || '#')}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#191919" d="M12 3C6.5 3 2 6.6 2 11c0 2.8 1.9 5.3 4.7 6.7l-1 3.6c-.1.3.3.6.6.4l4.2-2.8c.5.1 1 .1 1.5.1 5.5 0 10-3.6 10-8S17.5 3 12 3z"/></svg>카카오톡으로 바로 물어보기</a>
    </form>
    <div class="cl-done" id="cf-done" hidden><b>상담 신청이 접수되었어요</b><p>담당 멘토가 확인 후 남겨 주신 연락처로 연락드릴게요.</p><a class="btn btn-line" href="${R}eligibility/">기다리는 동안 응시자격 자가진단 해 보기</a></div>
  </div>
</div></section>
<main class="wrap">
<section class="el-sec">
  <h2>상담은 이렇게 진행돼요</h2>
  <ol class="cl-steps">
    <li><b>상담 신청</b>관심 자격과 학력을 남겨 주세요.</li>
    <li><b>응시자격 진단</b>지금 응시할 수 있는지, 부족한 것이 무엇인지 확인해요.</li>
    <li><b>준비 순서 설계</b>학점은행제·시험 일정·공부 순서를 정리해 드려요.</li>
    <li><b>시험 준비</b>필기·실기 특강으로 합격까지 이어서 준비해요.</li>
  </ol>
</section>
<section class="el-sec faq">
  <h2>자주 묻는 질문</h2>
  ${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n  ')}
</section>
</main>
${siteFooter(R)}
<script src="${R}assets/consult.js" defer></script>
</body></html>`);
}

// 3-0f) 자격 칼럼 (목록 + 글) ----------------------------------------------
{
  const certName = s => certBySlug(s)?.name;
  const colChips = x => [...x.category, ...x.certs.map(certName).filter(Boolean)].slice(0, 3);
  const navCols = R => `${HEADER(R, 'columns', '', 'consult/?from=header')}`;
  const headCommon = R => `${FONT}\n<link rel="stylesheet" href="${R}assets/hub.css">\n${FOOTER_CSS(R)}\n<link rel="stylesheet" href="${R}assets/elig.css">\n<link rel="stylesheet" href="${R}assets/columns.css">`;
  const card = (R, x) => `<a class="col-card" href="${R}columns/${x.slug}/">${x.cover ? `<img src="${esc(x.cover)}" alt="" loading="lazy">` : `<div class="ph"><span>${esc(x.title)}</span></div>`}<div class="in">${colChips(x).length ? `<div class="chips">${colChips(x).map(n => `<span class="chip">${n}</span>`).join('')}</div>` : ''}<h2>${esc(x.title)}</h2><p>${esc(x.description || '')}</p><span class="meta">${x.date} · ${esc(x.author || '자격 인사이트 편집팀')}</span></div></a>`;

  // 임시저장으로 돌리거나 지운 칼럼의 옛 페이지 정리
  if (fs.existsSync('columns')) for (const d of fs.readdirSync('columns', { withFileTypes: true }))
    if (d.isDirectory() && !COLUMNS.some(x => x.slug === d.name)) fs.rmSync(`columns/${d.name}`, { recursive: true, force: true });

  // 목록
  {
    const R = '../';
    const title = `자격 칼럼 · 응시자격·시험 준비·취업 이야기 | ${NAME}`;
    const desc = '응시자격 만들기, 과목별 공부법, 시험 개편 소식, 선임과 취업까지 자격 인사이트 상담팀이 직접 정리한 자격증 칼럼입니다.';
    write('columns/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/columns/' })}
${crumbLd([['홈', '/'], ['자격 칼럼', '/columns/']])}
${COLUMNS.length ? ld({ '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: COLUMNS.map((x, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/columns/${encodeURIComponent(x.slug)}/`, name: x.title })) }) : ''}
${headCommon(R)}
</head><body>
${navCols(R)}
<section class="hero col-hero"><div class="wrap">
  <div class="memo"><b>자격 칼럼</b> · 관리자 화면(Pages CMS, app.pagescms.org)에서 글을 쓰고 저장하면 GitHub Action이 자동으로 이 목록과 글 페이지를 만듭니다. "임시저장(draft)"을 켜 둔 글은 사이트에 나오지 않아요.</div>
  <div class="crumb"><a href="${R}">홈</a> › 자격 칼럼</div>
  <div class="col-hero-in">
    <div>
      <span class="eyebrow">상담 현장에서 나온 이야기</span>
      <h1>자격 칼럼</h1>
      <p>응시자격 만들기부터 공부법, 시험 개편 소식, 선임·취업까지. 상담에서 가장 많이 받는 질문을 칼럼으로 풀었어요.</p>
    </div>
    ${COLUMNS.length ? `<label class="col-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="col-q" type="search" placeholder="궁금한 자격이나 주제를 검색해 보세요" aria-label="칼럼 검색"></label>` : ''}
  </div>
</div></section>
<main class="wrap col-main">
${(() => {
  if (!COLUMNS.length) return `<div class="col-empty"><b>첫 칼럼을 준비하고 있어요</b><p>곧 응시자격·공부법·시험 소식을 정리한 글이 올라와요. 그 전에 아래에서 바로 확인해 보세요.</p><div class="col-empty-links"><a href="${R}eligibility/">응시자격 자가진단</a><a href="${R}appointment/">선임 기준</a><a href="${R}schedule/">시험일정</a></div></div>`;
  const fieldOfCol = x => [...new Set([...x.certs.map(s => certBySlug(s)?.field), ...COL_CATS.filter(k => x.category.includes(k.name)).map(k => k.id)].filter(Boolean))];
  const used = [...cfg.fields, ...COL_CATS].filter(fl => COLUMNS.some(x => fieldOfCol(x).includes(fl.id)));
  const attrs = x => `data-f="${fieldOfCol(x).join(' ')}" data-t="${esc((x.title + ' ' + (x.description || '') + ' ' + x.certs.map(certName).join(' ') + ' ' + x.category.join(' ')).toLowerCase())}"`;
  const rest = COLUMNS;
  const filters = used.length > 1 ? `<div class="col-filter" role="tablist" aria-label="분야별 보기"><button type="button" class="on" data-f="">전체 <small>${COLUMNS.length}</small></button>${used.map(fl => `<button type="button" data-f="${fl.id}" style="--fc:${fl.color}"><span class="dot" style="background:${fl.color}"></span>${fl.name} <small>${COLUMNS.filter(x => fieldOfCol(x).includes(fl.id)).length}</small></button>`).join('')}</div>` : '';
  return `${filters}
<div class="col-list" id="col-list">${rest.map(x => card(R, x).replace('<a class="col-card"', `<a class="col-card" ${attrs(x)}`)).join('')}</div>
<p class="col-none" id="col-none" hidden>찾는 칼럼이 없어요. 다른 단어로 검색하거나 <a href="${R}consult/?from=columns-search">무료 상담</a>으로 바로 물어보세요.</p>
<script>
(()=>{const q=document.getElementById('col-q'),btns=[...document.querySelectorAll('.col-filter button')],items=[...document.querySelectorAll('[data-t]')],none=document.getElementById('col-none');let f='';
function apply(){const s=(q?.value||'').trim().toLowerCase();let n=0;items.forEach(el=>{const ok=(!f||el.dataset.f.split(' ').includes(f))&&(!s||el.dataset.t.includes(s));el.hidden=!ok;if(ok)n++});none.hidden=n>0;}
btns.forEach(b=>b.addEventListener('click',()=>{f=b.dataset.f;btns.forEach(x=>x.classList.toggle('on',x===b));apply();}));q?.addEventListener('input',apply);})();
</script>`;
})()}
<section class="col-topics">
  <h2>주제별로 바로 찾기</h2>
  <div class="topic-grid">
    <a href="${R}eligibility/"><b>응시자격</b><span>학력·경력별 응시 조건과 자가진단</span></a>
    <a href="${R}appointment/"><b>선임 기준</b><span>내 자격으로 선임될 수 있는 곳</span></a>
    <a href="${R}schedule/"><b>시험일정</b><span>회차별 접수·시험·발표 일정</span></a>
    <a href="${R}jobs/"><b>취업·연봉</b><span>분야별 취업처와 연봉 분포</span></a>
  </div>
</section>
<div class="cta" style="margin:30px 0 56px"><div><h2>내 상황에 맞는 답이 필요하다면</h2><p>칼럼에서 다루지 못한 내 경우는 무료 상담으로 바로 확인해 드려요.</p></div><a class="btn" href="${R}consult/?from=columns">무료 상담 신청 →</a></div>
</main>
${siteFooter(R)}
</body></html>`);
  }

  // 글
  for (const x of COLUMNS) {
    const R = '../../';
    const path = `/columns/${x.slug}/`;
    const title = `${x.title} | ${NAME}`;
    const desc = x.description || x.body.replace(/[#>*_`\[\]()!-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
    // 본문: 소제목(h2·h3)에 목차용 id, 표는 가로 스크롤 상자로 감싸기
    const toc = [];
    const nb = noteBlocks(x.body, { R, certs: x.certs.map(certBySlug).filter(Boolean) });
    let html = nb.fill(marked.parse(nb.src)).replace(/<(h[23])>([\s\S]*?)<\/\1>/g, (_, tag, inner) => {
      const id = `s${toc.length + 1}`;
      if (tag === 'h2') toc.push({ id, text: inner.replace(/<[^>]+>/g, '') });
      else toc.push({ id, text: null });
      return `<${tag} id="${id}">${inner}</${tag}>`;
    }).replace(/<table>/g, '<div class="tbl-wrap"><table>').replace(/<\/table>/g, '</table></div>');
    const tocItems = toc.filter(t => t.text);
    const plain = x.body.replace(/<[^>]+>|[#>*_`|\-\[\]()!]/g, '');
    const minutes = Math.max(1, Math.round(plain.replace(/\s/g, '').length / 500));
    const summary = String(x.summary || '').split(/\r?\n/).map(s => s.replace(/^[-*•\s]+/, '').trim()).filter(Boolean);
    const rel = x.certs.map(certBySlug).filter(Boolean);
    const others = COLUMNS.filter(y => y !== x).slice(0, 3);
    const author = x.author || '자격 인사이트 편집팀';
    const mg = managerOf(author);
    const firstCert = rel[0];
    const img = makeColumnImages({ slug: x.slug, title: x.title, tags: colChips(x), mentor: mg });
    const consultHref = `${R}consult/?${firstCert ? `cert=${encodeURIComponent(firstCert.name)}&` : ''}from=column`;
    const authorCard = mg ? `<div class="art-author has-cta"><a class="aa-photo" href="${R}managers/#${mg.id}" aria-label="${esc(mg.name)} 멘토 소개"><img src="${R}assets/managers/${mg.id}-160.webp" alt="" width="56" height="56" style="width:56px;height:56px;border-radius:50%;object-fit:cover;flex:none"></a><div class="aa-text"><b><a href="${R}managers/#${mg.id}">${esc(mg.name)} 멘토</a> <span style="font-weight:600;color:var(--muted);font-size:13.5px">· ${esc(mg.title)} ${mg.years}년 차</span></b>${x.mentorNote ? `<p class="aa-note">“${esc(x.mentorNote)}”</p>` : esc(mg.intro)}</div><a class="btn aa-cta" href="${R}consult/?manager=${encodeURIComponent(mg.name)}${firstCert ? `&cert=${encodeURIComponent(firstCert.name)}` : ''}&from=column-author">이 멘토에게 상담 받기</a></div>` : `<div class="art-author"><i>${esc(author.slice(0, 1))}</i><div><b>${esc(author)}</b>${esc(x.authorBio || '자격 인사이트 상담팀 · 응시자격 설계와 시험 준비를 상담합니다.')}</div></div>`;
    const tocLinks = tocItems.map(t => `<a href="#${t.id}">${t.text}</a>`).join('');
    write(`columns/${x.slug}/index.html`, `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path, type: 'article', image: x.cover ? (x.cover.startsWith('http') ? x.cover : SITE + x.cover) : (img ? `${SITE}${img.og}?v=${img.v}` : undefined) })}
${crumbLd([['홈', '/'], ['자격 칼럼', '/columns/'], [x.title, path]])}
${ld({ '@context': 'https://schema.org', '@type': 'Article', headline: x.title, description: desc, datePublished: x.published, dateModified: x.updated ? new Date(x.updated).toISOString().slice(0, 10) : x.date, author: mg ? { '@type': 'Person', name: mg.name, jobTitle: mg.title, url: `${SITE}/managers/#${mg.id}` } : { '@type': 'Organization', name: author }, publisher: { '@type': 'Organization', name: NAME, url: SITE + '/' }, mainEntityOfPage: SITE + encodeURI(path), ...(x.cover ? { image: x.cover.startsWith('http') ? x.cover : SITE + x.cover } : {}) })}
${nb.faq.length ? ld({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: nb.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }) : ''}
${nb.howto.map(h => ld({ '@context': 'https://schema.org', '@type': 'HowTo', name: h.name, step: h.steps.map((t, i) => ({ '@type': 'HowToStep', position: i + 1, text: t })) })).join('\n')}
${headCommon(R)}
<link rel="stylesheet" href="${R}assets/column-note.css">
</head><body>
${navCols(R)}
<div class="read-bar" id="read-bar"></div>
<section class="hero art-hero"><div class="wrap">
  <div class="crumb"><a href="${R}">홈</a> › <a href="${R}columns/">자격 칼럼</a></div>
  ${(rel.length || x.category.length) ? `<div class="chips" style="margin-top:16px">${x.category.map(n => `<span class="chip">${esc(n)}</span>`).join('')}${rel.map(c => `<a class="chip" href="${R}certs/${c.slug}/">${c.name}</a>`).join('')}</div>` : ''}
  <h1>${esc(x.title)}</h1>
  ${x.description ? `<p class="dek">${esc(x.description)}</p>` : ''}
  <div class="art-meta">${mg ? '' : `<b>${esc(author)}</b><span class="dot"></span>`}<span>${x.date}${x.updated ? ` (수정 ${new Date(x.updated).toISOString().slice(0, 10)})` : ''}</span><span class="dot"></span><span>${minutes}분 읽기</span></div>
</div></section>
<main class="wrap">
  <div class="art-layout">
    <div>
      ${authorCard}
      ${x.cover ? `<img class="art-cover" src="${esc(x.cover)}" alt="">` : ''}
      ${tocItems.length > 1 ? `<div class="toc-mobile"><details><summary>목차 (${tocItems.length})</summary>${tocLinks}</details></div>` : ''}
      ${summary.length ? `<div class="art-summary"><b>3줄 요약</b><ul>${summary.map(s => `<li>${esc(s)}</li>`).join('')}</ul></div>` : ''}
      <article class="art note" id="art">${html}</article>
      ${authorCard}
    </div>
    <aside class="art-side">
      ${tocItems.length > 1 ? `<div class="toc-box" id="toc" role="navigation" aria-label="목차"><b>목차</b>${tocLinks}</div>` : ''}
      <div class="side-cta"><p>${firstCert ? `${firstCert.name}, 내 학력으로 언제 응시할 수 있을까요?` : '내 학력으로 언제 응시할 수 있을까요?'}</p><a class="btn" href="${consultHref}">무료 상담 신청</a></div>
    </aside>
  </div>
  ${rel.length ? `<section class="el-sec"><h2>이 글과 관련된 자격</h2><div class="art-rel">${rel.map(c => `<a href="${R}certs/${c.slug}/"><b>${c.name}</b><span>${c.desc}</span></a>`).join('')}</div></section>` : ''}
  <div class="cta"><div><h2>${firstCert ? `${firstCert.name}, 내 상황에선 어떻게 준비할까?` : '내 상황에 맞는 준비 순서가 궁금하다면'}</h2><p>학력·경력을 알려 주시면 응시자격부터 시험 준비까지 무료로 설계해 드려요.</p></div><a class="btn" href="${consultHref}">무료 상담 신청 →</a></div>
  ${others.length ? `<section style="margin:30px 0 56px"><h2 style="font-size:21px;margin:0 0 14px">다른 칼럼</h2><div class="col-list">${others.map(y => card(R, y)).join('')}</div></section>` : '<div style="height:40px"></div>'}
</main>
${siteFooter(R)}
<script>
(()=>{const art=document.getElementById('art');if(!art||!('IntersectionObserver' in window)||matchMedia('(prefers-reduced-motion: reduce)').matches)return;const boxes=[...art.querySelectorAll('.nb-answer')];if(!boxes.length)return;art.classList.add('stamp-ready');const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('stamped');io.unobserve(e.target)}}),{threshold:.55});boxes.forEach(b=>io.observe(b))})();
(()=>{const bar=document.getElementById('read-bar'),art=document.getElementById('art');
const links=[...document.querySelectorAll('#toc a')];const heads=links.map(a=>document.getElementById(a.hash.slice(1)));
function on(){const r=art.getBoundingClientRect(),h=r.height-innerHeight;bar.style.width=Math.min(100,Math.max(0,-r.top/(h>0?h:1)*100))+'%';
let cur=0;heads.forEach((h,i)=>{if(h&&h.getBoundingClientRect().top<120)cur=i});links.forEach((a,i)=>a.classList.toggle('on',i===cur));}
addEventListener('scroll',on,{passive:true});on();})();
</script>
</body></html>`);
  }

  // 관리자 화면(Pages CMS) 설정: 종목 목록을 data/certs.json 에서 자동 반영
  const pagesYml = {
    // 편집자(팀원)의 이름·이메일을 저장 기록(커밋)에 남깁니다. 기본값(app)이면 초대한 팀원의 저장이 앱 이름으로만 남아요.
    settings: { commit: { identity: 'user' } },
    media: { input: 'assets/uploads', output: '/assets/uploads' },
    content: [{
      name: 'columns', label: '자격 칼럼', type: 'collection', path: 'content/columns',
      filename: '{year}-{month}-{day}-{fields.slug}.md',
      view: { fields: ['title', 'date', 'time', 'author', 'draft'], primary: 'title', sort: ['date'], default: { sort: 'date', order: 'desc' } },
      fields: [
        { name: 'title', label: '제목', type: 'string', required: true, description: '검색 결과에 나오는 제목이에요. 30~40자 안에서 핵심 검색어를 앞에 두세요.' },
        { name: 'slug', label: '주소(영문)', type: 'string', required: true, pattern: { regex: '^[a-z0-9-]+$', message: '영문 소문자, 숫자, 하이픈(-)만 쓸 수 있어요' }, description: '예: industrial-safety-eligibility-highschool → 자격인사이트.kr/columns/industrial-safety-eligibility-highschool/' },
        { name: 'description', label: '요약(검색 설명)', type: 'text', required: true, description: '검색 결과 제목 아래에 나오는 2문장 요약이에요. 80~120자를 권장해요.' },
        { name: 'summary', label: '3줄 요약', type: 'text', description: '새 형식(:::answer 직답 블록)으로 쓰는 글은 비워 두세요. 직답 블록과 내용이 겹쳐요. 예전 형식 글에만 써요.' },
        { name: 'date', label: '발행일', type: 'date', required: true },
        { name: 'time', label: '발행 시간', type: 'select', options: { values: PUBLISH_HOURS }, description: '예약 발행: 발행일과 이 시간(한국 시간)이 되면 사이트에 자동으로 올라가요(보통 정시 후 5~15분, 붐비면 더 늦을 수 있어요). 임시저장은 꺼 두세요. 비워 두면 발행일 0시예요.' },
        { name: 'updated', label: '수정일', type: 'date', description: '내용을 크게 고쳤을 때만 넣어 주세요.' },
        { name: 'author', label: '작성자', type: 'select', required: true, default: '자격 인사이트 편집팀', options: { values: [...MANAGERS.map(m => `${m.name} 멘토`), '자격 인사이트 편집팀'] }, description: '멘토를 고르면 글 아래에 멘토 명함이 붙고, 멘토 소개 페이지에도 이 글이 연결돼요.' },
        { name: 'mentorNote', label: '멘토의 한마디', type: 'string', description: '글 맨 아래 멘토 카드에 나와요. 이 글과 관련된 응원 한두 문장(60자 이내)을 멘토 말투로 적어 주세요. 예: 꼼꼼하게 정보처리기사 응시, 취득까지 함께해 드릴게요! (작성자가 멘토일 때만 보여요. 합격 보장 표현은 쓰지 않아요)' },
        { name: 'authorBio', label: '작성자 소개 (편집팀 글용)', type: 'string', description: '작성자가 편집팀일 때만 쓰여요. 멘토 글은 위의 멘토의 한마디를 써 주세요.' },
        { name: 'certs', label: '관련 자격', type: 'select', options: { multiple: true, values: cfg.certs.map(c => ({ value: c.slug, label: c.name })) }, description: '고른 자격의 상세 페이지에 이 칼럼이 함께 나와요.' },
        { name: 'category', label: '카테고리', type: 'select', options: { multiple: true, values: COL_CATS.map(k => k.name) }, description: '관련 자격이 없거나 학점은행제 제도를 다루는 글이면 "학점은행제"를 고르세요. 칼럼 목록의 분류 버튼과 글 위쪽 태그에 나와요.' },
        { name: 'cover', label: '대표 이미지', type: 'image', description: '가로형(16:9)을 권장해요. 없으면 제목 카드가 자동으로 만들어져요.' },
        { name: 'draft', label: '임시저장(사이트에 안 보이게)', type: 'boolean', default: true },
        { name: 'body', label: '본문 (마크다운)', type: 'code', options: { language: 'markdown' }, required: true, description: '칼럼 작성 프롬프트(tools/column-prompt.md)로 만든 마크다운을 그대로 붙여 넣으세요. :::answer 같은 블록이 깨지지 않도록 이 칸은 마크다운 입력입니다.' },
      ],
    }, {
      name: 'notices', label: '공지사항', type: 'collection', path: 'content/notices',
      filename: '{year}-{month}-{day}-{hour}{minute}{second}.md',
      view: { fields: ['title', 'category', 'date', 'time', 'pinned', 'draft'], primary: 'title', sort: ['date'], default: { sort: 'date', order: 'desc' } },
      fields: [
        { name: 'title', label: '제목', type: 'string', required: true, description: '예: 2027년 1학기 학점은행제 개강반 모집 안내' },
        { name: 'category', label: '분류', type: 'select', required: true, default: '공지', options: { values: NOTICE_CATS } },
        { name: 'date', label: '게시일', type: 'date', required: true },
        { name: 'time', label: '발행 시간', type: 'select', options: { values: PUBLISH_HOURS }, description: '예약 발행: 발행일과 이 시간(한국 시간)이 되면 사이트에 자동으로 올라가요(보통 정시 후 5~15분, 붐비면 더 늦을 수 있어요). 임시저장은 꺼 두세요. 비워 두면 발행일 0시예요.' },
        { name: 'pinned', label: '상단 고정', type: 'boolean', default: false, description: '켜면 목록 맨 위에 고정돼요. 중요한 공지 1~3개만 고정하는 것을 권장해요.' },
        { name: 'description', label: '한 줄 요약', type: 'string', description: '목록과 검색 결과에 나오는 짧은 설명이에요. 비워 두면 본문 앞부분이 쓰여요.' },
        { name: 'slug', label: '주소(영문, 선택)', type: 'string', pattern: { regex: '^[a-z0-9-]*$', message: '영문 소문자, 숫자, 하이픈(-)만 쓸 수 있어요' }, description: '비워 두면 파일 이름(날짜-시간)이 주소가 돼요. 예: 2027-spring-class → 자격인사이트.kr/notices/2027-spring-class/' },
        { name: 'draft', label: '임시저장(사이트에 안 보이게)', type: 'boolean', default: false },
        { name: 'body', label: '본문', type: 'rich-text', required: true },
      ],
    }, {
      name: 'reviews', label: '학습자 후기', type: 'collection', path: 'content/reviews',
      filename: '{year}-{month}-{day}-{hour}{minute}{second}.md',
      view: { fields: ['title', 'name', 'cert', 'consent', 'draft'], primary: 'title', sort: ['date'], default: { sort: 'date', order: 'desc' } },
      fields: [
        { name: 'consent', label: '게시 동의 받음', type: 'boolean', default: false, description: '실제 학습자에게 후기 게시 동의를 받았을 때만 켜 주세요. 꺼져 있으면 사이트에 나오지 않아요. 지어낸 후기나 대가를 주고 받은 후기를 그 사실을 알리지 않고 올리면 표시광고법 위반이 될 수 있어요.' },
        { name: 'title', label: '한 줄 후기(제목)', type: 'string', required: true, description: '예: 고졸 생산직 5년 차, 1년 만에 산업안전기사 응시자격을 갖췄어요' },
        { name: 'name', label: '표시 이름', type: 'string', required: true, default: '김○○ 님', description: '실명 대신 성과 ○ 표시로 적어 주세요. 예: 김○○ 님' },
        { name: 'cert', label: '목표 자격', type: 'select', options: { values: cfg.certs.map(c => ({ value: c.slug, label: c.name })) } },
        { name: 'start', label: '시작 상황', type: 'string', description: '예: 고졸 · 제조업 생산직 5년' },
        { name: 'period', label: '준비 기간', type: 'string', description: '예: 1년 2개월' },
        { name: 'result', label: '결과', type: 'string', description: '예: 응시자격 취득, 필기 합격, 최종 합격' },
        { name: 'date', label: '게시일', type: 'date', required: true },
        { name: 'time', label: '발행 시간', type: 'select', options: { values: PUBLISH_HOURS }, description: '예약 발행: 발행일과 이 시간(한국 시간)이 되면 사이트에 자동으로 올라가요(보통 정시 후 5~15분, 붐비면 더 늦을 수 있어요). 임시저장은 꺼 두세요. 비워 두면 발행일 0시예요.' },
        { name: 'slug', label: '주소(영문, 선택)', type: 'string', pattern: { regex: '^[a-z0-9-]*$', message: '영문 소문자, 숫자, 하이픈(-)만 쓸 수 있어요' }, description: '비워 두면 파일 이름(날짜-시간)이 주소가 돼요.' },
        { name: 'draft', label: '임시저장(사이트에 안 보이게)', type: 'boolean', default: false },
        { name: 'body', label: '후기 본문', type: 'rich-text', required: true },
      ],
    }],
  };
  fs.writeFileSync('.pages.yml', '# 자격 인사이트 관리자 화면(Pages CMS) 설정 — build.mjs 가 자동 생성합니다. 직접 고치지 마세요.\n' + YAML.stringify(pagesYml));

  // 사이트 안 관리자 화면(/admin, Sveltia CMS) 설정: 위 Pages CMS 설정을 그대로 옮겨요. 두 화면 모두 같은 파일을 고쳐요.
  // 로그인은 GitHub 토큰(Sign In with Token). 본문 칸 이름이 body 라 프런트매터 아래 본문으로 저장돼요.
  const toSveltiaField = f => {
    const o = { name: f.name, label: f.label };
    if (f.description) o.hint = f.description;
    o.required = !!f.required;
    if (f.default !== undefined) o.default = f.default;
    if (f.type === 'string') o.widget = 'string';
    else if (f.type === 'text') o.widget = 'text';
    else if (f.type === 'date') { o.widget = 'datetime'; o.type = 'date'; o.picker_utc = true; }
    else if (f.type === 'boolean') o.widget = 'boolean';
    else if (f.type === 'image') o.widget = 'image';
    else if (f.type === 'code') { o.widget = 'markdown'; o.modes = ['raw']; }   // :::answer 블록이 깨지지 않도록 마크다운 원문 입력만
    else if (f.type === 'rich-text') o.widget = 'markdown';
    else if (f.type === 'select') {
      o.widget = 'select';
      if (f.options.multiple) o.multiple = true;
      o.options = f.options.values;
    }
    if (f.pattern) o.pattern = [f.pattern.regex, f.pattern.message];
    return o;
  };
  const sveltia = {
    backend: { name: 'github', repo: 'afftwt/jagyeok-insight', branch: 'main', auth_methods: ['token'] },
    site_url: SITE,
    media_folder: '/' + pagesYml.media.input,
    public_folder: pagesYml.media.output,
    collections: pagesYml.content.map(c => ({
      name: c.name, label: c.label, folder: c.path, create: true,
      extension: 'md', format: 'frontmatter',
      // 파일 이름은 Pages CMS 와 같은 모양: 날짜-주소.md / 날짜-시분초.md (날짜는 발행일 칸 기준)
      slug: c.filename.replace('.md', '').replace(/\{(year|month|day|hour|minute|second)\}/g, '{{$1}}').replace('{fields.slug}', '{{fields.slug}}'),
      summary: '{{title}}  ·  {{date}}' + (c.fields.some(f => f.name === 'time') ? ' {{time}}' : '') + (c.name === 'columns' ? '  ·  {{author}}' : ''),
      sortable_fields: { fields: ['date', 'title'], default: { field: 'date', direction: 'descending' } },
      fields: c.fields.map(toSveltiaField),
    })),
  };
  fs.mkdirSync('admin', { recursive: true });
  fs.writeFileSync('admin/config.yml', '# 자격 인사이트 관리자 화면(/admin, Sveltia CMS) 설정 — build.mjs 가 .pages.yml 과 같은 내용으로 자동 생성합니다. 직접 고치지 마세요.\n' + YAML.stringify(sveltia));
  fs.writeFileSync('admin/index.html', `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>관리자 · 자격 인사이트</title>
<link rel="icon" href="/assets/favicon.svg"></head>
<body><script src="https://unpkg.com/@sveltia/cms/dist/sveltia-cms.js"></script></body></html>
`);
}

// 3-0f2) 공지사항 (목록 + 글) ---------------------------------------------
// 행정절차·개강반 안내 등 수시 공지. 관리자 화면(Pages CMS)의 "공지사항"에서 쓰면 GitHub Action이 다시 빌드합니다.
{
  const headCommon = R => `${FONT}\n<link rel="stylesheet" href="${R}assets/hub.css">\n${FOOTER_CSS(R)}\n<link rel="stylesheet" href="${R}assets/elig.css">\n<link rel="stylesheet" href="${R}assets/columns.css">\n<link rel="stylesheet" href="${R}assets/notices.css">`;
  const header = R => `${HEADER(R, 'notices', '', 'consult/?from=header')}`;
  const plainOf = md => String(md || '').replace(/<[^>]+>|!\[[^\]]*\]\([^)]*\)|[#>*_`|]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
  const descOf = x => x.description || plainOf(x.body).slice(0, 110);
  const catCls = c => ({ '공지': 'c0', '행정절차': 'c1', '개강반 안내': 'c2', '이벤트': 'c3' }[c] || 'c0');
  const badge = x => `<span class="nt-cat ${catCls(x.category)}">${esc(x.category)}</span>`;

  // 지운 공지·임시저장으로 돌린 공지의 옛 페이지 정리
  if (fs.existsSync('notices')) for (const d of fs.readdirSync('notices', { withFileTypes: true }))
    if (d.isDirectory() && !NOTICES.some(x => x.slug === d.name)) fs.rmSync(`notices/${d.name}`, { recursive: true, force: true });

  // 목록
  {
    const R = '../';
    const title = `공지사항 · 행정절차·개강반 안내 | ${NAME}`;
    const desc = '학점은행제 행정절차, 개강반 모집, 시험·접수 관련 안내 등 자격 인사이트의 새 소식을 알려 드려요.';
    const used = NOTICE_CATS.filter(c => NOTICES.some(x => x.category === c));
    const row = (x, i) => `<a class="nt-row${x.pinned ? ' pin' : ''}" href="${R}notices/${x.slug}/" data-c="${esc(x.category)}" data-t="${esc((x.title + ' ' + descOf(x)).toLowerCase())}" data-d="${x.date}"${i >= 20 ? ' data-more hidden' : ''}>
  <span class="nt-no">${x.pinned ? '<b>고정</b>' : ''}</span>${badge(x)}
  <span class="nt-ti"><b>${esc(x.title)}</b><i class="nt-new" hidden>N</i></span>
  <span class="nt-date">${x.date.replace(/-/g, '.')}</span></a>`;
    write('notices/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/notices/' })}
${crumbLd([['홈', '/'], ['공지사항', '/notices/']])}
${headCommon(R)}
</head><body>
${header(R)}
<section class="hero nt-hero"><div class="wrap">
  <div class="memo"><b>공지사항</b> · 관리자 화면(Pages CMS, app.pagescms.org)의 "공지사항"에서 글을 쓰고 저장하면 GitHub Action이 자동으로 이 목록과 글 페이지를 만듭니다. "상단 고정"을 켜면 맨 위에 고정돼요.</div>
  <div class="crumb"><a href="${R}">홈</a> › 공지사항</div>
  <h1>공지사항</h1>
  <p>행정절차, 개강반 모집, 시험·접수 관련 안내를 수시로 알려 드려요.</p>
</div></section>
<main class="wrap nt-main">
${NOTICES.length ? `<div class="nt-tools">
  ${used.length > 1 ? `<div class="nt-tabs" role="tablist" aria-label="분류별 보기"><button type="button" class="on" data-c="">전체 <small>${NOTICES.length}</small></button>${used.map(c => `<button type="button" data-c="${esc(c)}">${esc(c)} <small>${NOTICES.filter(x => x.category === c).length}</small></button>`).join('')}</div>` : '<div></div>'}
  <label class="nt-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="nt-q" type="search" placeholder="공지 검색" aria-label="공지 검색"></label>
</div>
<div class="nt-list" id="nt-list">${NOTICES.map(row).join('')}</div>
<p class="nt-none" id="nt-none" hidden>찾는 공지가 없어요. 다른 단어로 검색해 보세요.</p>
${NOTICES.length > 20 ? '<button type="button" class="nt-more" id="nt-more">공지 더 보기</button>' : ''}
<script>
(()=>{const q=document.getElementById('nt-q'),btns=[...document.querySelectorAll('.nt-tabs button')],rows=[...document.querySelectorAll('.nt-row')],none=document.getElementById('nt-none'),more=document.getElementById('nt-more');let c='',all=false;
const now=Date.now();rows.forEach(r=>{if(now-new Date(r.dataset.d+'T00:00:00+09:00')<7*864e5)r.querySelector('.nt-new').hidden=false});
function apply(){const s=(q.value||'').trim().toLowerCase();const filtering=c||s;let n=0;rows.forEach(r=>{const ok=(!c||r.dataset.c===c)&&(!s||r.dataset.t.includes(s));r.hidden=!ok||(!filtering&&!all&&r.hasAttribute('data-more'));if(ok)n++});none.hidden=n>0;if(more)more.hidden=all||filtering;}
btns.forEach(b=>b.addEventListener('click',()=>{c=b.dataset.c;btns.forEach(x=>x.classList.toggle('on',x===b));apply();}));q.addEventListener('input',apply);more&&more.addEventListener('click',()=>{all=true;apply();});})();
</script>` : `<div class="col-empty"><b>아직 올라온 공지가 없어요</b><p>행정절차, 개강반 안내 같은 새 소식이 생기면 여기에 알려 드릴게요.</p></div>`}
<div class="cta" style="margin:36px 0 56px"><div><h2>지금 수강이 필요한 상황이라면?</h2><p>개강 일정에 맞춰, 내 학력·경력에 필요한 과목과 학점을 무료로 설계해 드려요.</p></div><a class="btn" href="${R}consult/?from=notices">무료 상담 신청 →</a></div>
</main>
${siteFooter(R)}
</body></html>`);
  }

  // 글
  NOTICES.forEach((x, i) => {
    const R = '../../';
    const path = `/notices/${x.slug}/`;
    const title = `${x.title} | ${NAME} 공지사항`;
    const desc = descOf(x);
    const html = marked.parse(x.body).replace(/<table>/g, '<div class="tbl-wrap"><table>').replace(/<\/table>/g, '</table></div>')
      // 매뉴얼형 공지의 화면 캡처: 누르면 원본 크기로 열리고, 휴대폰에서도 읽히도록 alt 문구를 사진 아래 큰 글씨로 보여 줌
      .replace(/<figure class="nt-shot">(<img [^>]*?src="([^"]+)"[^>]*?alt="([^"]*)"[^>]*>)<\/figure>/g, (_, img, src, alt) => `<figure class="nt-shot"><a href="${src}" target="_blank" rel="noopener" aria-label="원본 크기로 보기">${img}</a><figcaption>${alt}</figcaption></figure>`);
    // 이전·다음 글은 고정 여부와 관계없이 날짜순
    const byDate = [...NOTICES].sort((a, b) => b.date.localeCompare(a.date) || b.file.localeCompare(a.file));
    const k = byDate.indexOf(x), newer = byDate[k - 1], older = byDate[k + 1];
    const nav = (lab, y) => y ? `<a href="${R}notices/${y.slug}/"><span>${lab}</span><b>${esc(y.title)}</b><em>${y.date.replace(/-/g, '.')}</em></a>` : `<div class="empty"><span>${lab}</span><b>${lab === '이전 글' ? '이전 글이 없어요' : '다음 글이 없어요'}</b></div>`;
    write(`notices/${x.slug}/index.html`, `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path, type: 'article' })}
${crumbLd([['홈', '/'], ['공지사항', '/notices/'], [x.title, path]])}
${ld({ '@context': 'https://schema.org', '@type': 'Article', headline: x.title, description: desc, datePublished: x.published, dateModified: x.date, author: { '@type': 'Organization', '@id': SITE + '/#org', name: NAME }, publisher: { '@type': 'Organization', '@id': SITE + '/#org', name: NAME, url: SITE + '/' }, mainEntityOfPage: SITE + encodeURI(path) })}
${headCommon(R)}
</head><body>
${header(R)}
<section class="hero nt-hero nt-hero-art"><div class="wrap">
  <div class="crumb"><a href="${R}">홈</a> › <a href="${R}notices/">공지사항</a></div>
  <div class="nt-art-meta">${badge(x)}${x.pinned ? '<span class="nt-pin">상단 고정</span>' : ''}</div>
  <h1>${esc(x.title)}</h1>
  <p class="nt-art-date">${NAME} · ${x.date.replace(/-/g, '.')}</p>
</div></section>
<main class="wrap nt-main">
  <article class="art nt-art">${html}</article>
  <nav class="nt-pn" aria-label="이전·다음 공지">${nav('다음 글', newer)}${nav('이전 글', older)}</nav>
  <div class="nt-back"><a class="btn btn-line" href="${R}notices/">목록으로</a></div>
  <div class="cta" style="margin:30px 0 56px"><div><h2>지금 수강이 필요한 상황이라면?</h2><p>개강 일정에 맞춰, 내 학력·경력에 필요한 과목과 학점을 무료로 설계해 드려요.</p></div><a class="btn" href="${R}consult/?from=notice">무료 상담 신청 →</a></div>
</main>
${siteFooter(R)}
</body></html>`);
  });
}

// 3-0f3) 학습자 후기 (목록 + 글) ------------------------------------------
// 실제 학습자에게 게시 동의를 받은 후기만 올립니다. 관리자 화면(Pages CMS)의 "학습자 후기"에서 "게시 동의 받음"을 켜야 사이트에 나와요.
{
  const headCommon = R => `${FONT}\n<link rel="stylesheet" href="${R}assets/hub.css">\n${FOOTER_CSS(R)}\n<link rel="stylesheet" href="${R}assets/elig.css">\n<link rel="stylesheet" href="${R}assets/columns.css">\n<link rel="stylesheet" href="${R}assets/notices.css">\n<link rel="stylesheet" href="${R}assets/reviews.css">`;
  const header = R => `${HEADER(R, 'reviews', '', 'consult/?from=header')}`;
  const plainOf = md => String(md || '').replace(/<[^>]+>|!\[[^\]]*\]\([^)]*\)|[#>*_`|]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
  const certOf = x => certBySlug(x.cert);
  const fieldOf = x => certOf(x) && field(certOf(x).field);
  const meta = x => [x.start, x.period && `준비 ${x.period}`].filter(Boolean).map(esc).join(' · ');

  if (fs.existsSync('reviews')) for (const d of fs.readdirSync('reviews', { withFileTypes: true }))
    if (d.isDirectory() && !REVIEWS.some(x => x.slug === d.name)) fs.rmSync(`reviews/${d.name}`, { recursive: true, force: true });

  // 목록
  {
    const R = '../';
    const title = `학습자 후기 · 학점은행제로 응시자격 갖춘 이야기 | ${NAME}`;
    const desc = '학력·경력이 부족했던 학습자들이 학점은행제로 응시자격을 갖추고 기사·산업기사에 도전한 실제 후기를 모았어요.';
    const used = cfg.fields.filter(fl => REVIEWS.some(x => fieldOf(x) === fl));
    const card = x => { const c = certOf(x), fl = fieldOf(x); return `<a class="rv-card" href="${R}reviews/${x.slug}/" data-f="${fl ? fl.id : ''}">
  <div class="rv-top">${c ? `<span class="chip" style="${fl ? `background:${fl.soft};color:${fl.color}` : ''}">${esc(c.name)}</span>` : ''}${x.result ? `<span class="rv-result">${esc(x.result)}</span>` : ''}</div>
  <h2>“${esc(x.title)}”</h2>
  <p>${esc(plainOf(x.body).slice(0, 120))}${plainOf(x.body).length > 120 ? '…' : ''}</p>
  <div class="rv-who"><i>${esc(String(x.name || '학습자').slice(0, 1))}</i><div><b>${esc(x.name || '학습자')}</b>${meta(x) ? `<span>${meta(x)}</span>` : ''}</div></div></a>`; };
    write('reviews/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/reviews/', index: REVIEWS.length > 0 })}
${crumbLd([['홈', '/'], ['학습자 후기', '/reviews/']])}
${headCommon(R)}
</head><body>
${header(R)}
<section class="hero nt-hero"><div class="wrap">
  <div class="memo"><b>학습자 후기</b> · 관리자 화면(Pages CMS)의 "학습자 후기"에서 작성합니다. 실제 학습자에게 게시 동의를 받은 후기만 "게시 동의 받음"을 켜고 올려 주세요. 동의가 꺼져 있거나 임시저장인 후기는 사이트에 나오지 않아요.</div>
  <div class="crumb"><a href="${R}">홈</a> › 학습자 후기</div>
  <h1>학습자 후기</h1>
  <p>학력·경력이 부족했던 분들이 학점은행제로 응시자격을 갖추고 자격증에 도전한 이야기예요.</p>
</div></section>
<main class="wrap nt-main">
${REVIEWS.length ? `${used.length > 1 ? `<div class="nt-tools"><div class="nt-tabs" role="tablist" aria-label="분야별 보기"><button type="button" class="on" data-f="">전체 <small>${REVIEWS.length}</small></button>${used.map(fl => `<button type="button" data-f="${fl.id}">${fl.name} <small>${REVIEWS.filter(x => fieldOf(x) === fl).length}</small></button>`).join('')}</div></div>` : ''}
<div class="rv-grid">${REVIEWS.map(card).join('')}</div>
<script>(()=>{const b=[...document.querySelectorAll('.nt-tabs button')],c=[...document.querySelectorAll('.rv-card')];b.forEach(x=>x.addEventListener('click',()=>{b.forEach(y=>y.classList.toggle('on',y===x));c.forEach(k=>k.hidden=!!x.dataset.f&&k.dataset.f!==x.dataset.f)}))})();</script>`
  : `<div class="col-empty"><b>학습자 후기를 모으고 있어요</b><p>학점은행제로 응시자격을 갖춘 학습자들의 이야기를 곧 이곳에 소개할게요.</p><div class="col-empty-links">${(cfg.site.channels || []).filter(c => /cafe/.test(c.url)).map(c => `<a href="${esc(c.url)}" target="_blank" rel="noopener">네이버 카페 보기</a>`).join('')}<a href="${R}eligibility/">응시자격 자가진단</a></div></div>`}
<div class="cta" style="margin:36px 0 56px"><div><h2>다음 후기의 주인공이 되어 보세요</h2><p>지금 학력·경력에서 응시자격까지 필요한 과목과 학점을 무료로 설계해 드려요.</p></div><a class="btn" href="${R}consult/?from=reviews">무료 상담 신청 →</a></div>
</main>
${siteFooter(R)}
</body></html>`);
  }

  // 글
  for (const x of REVIEWS) {
    const R = '../../';
    const path = `/reviews/${x.slug}/`;
    const title = `${x.title} - ${x.name || '학습자'} 후기 | ${NAME}`;
    const desc = plainOf(x.body).slice(0, 120);
    const c = certOf(x), fl = fieldOf(x);
    const others = REVIEWS.filter(y => y !== x).slice(0, 3);
    write(`reviews/${x.slug}/index.html`, `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path, type: 'article' })}
${crumbLd([['홈', '/'], ['학습자 후기', '/reviews/'], [x.title, path]])}
${headCommon(R)}
</head><body>
${header(R)}
<section class="hero nt-hero nt-hero-art"><div class="wrap">
  <div class="crumb"><a href="${R}">홈</a> › <a href="${R}reviews/">학습자 후기</a></div>
  <div class="nt-art-meta">${c ? `<a class="chip" href="${R}certs/${c.slug}/" style="background:rgba(255,255,255,.14);color:#fff">${esc(c.name)}</a>` : ''}${x.result ? `<span class="nt-pin">${esc(x.result)}</span>` : ''}</div>
  <h1>“${esc(x.title)}”</h1>
  <p class="nt-art-date">${esc(x.name || '학습자')}${meta(x) ? ` · ${meta(x)}` : ''} · ${x.date.replace(/-/g, '.')}</p>
</div></section>
<main class="wrap nt-main">
  <article class="art nt-art">${marked.parse(x.body)}</article>
  <p class="rv-note">학습자 본인의 경험이며, 응시자격과 준비 기간은 학력·경력에 따라 달라요.</p>
  <div class="nt-back"><a class="btn btn-line" href="${R}reviews/">후기 목록으로</a></div>
  <div class="cta" style="margin:30px 0 30px"><div><h2>${c ? `${esc(c.name)}, 나도 응시할 수 있을까?` : '나도 응시자격을 갖출 수 있을까?'}</h2><p>지금 학력·경력에서 필요한 과목과 학점을 무료로 설계해 드려요.</p></div><a class="btn" href="${R}consult/?${c ? `cert=${encodeURIComponent(c.name)}&` : ''}from=review">무료 상담 신청 →</a></div>
  ${others.length ? `<section style="margin:0 0 56px"><h2 style="font-size:21px;margin:0 0 14px">다른 후기</h2><div class="rv-grid">${others.map(y => `<a class="rv-card" href="${R}reviews/${y.slug}/"><h2>“${esc(y.title)}”</h2><div class="rv-who"><i>${esc(String(y.name || '학습자').slice(0, 1))}</i><div><b>${esc(y.name || '학습자')}</b>${meta(y) ? `<span>${meta(y)}</span>` : ''}</div></div></a>`).join('')}</div></section>` : '<div style="height:40px"></div>'}
</main>
${siteFooter(R)}
</body></html>`);
  }
}

// 3-0g) 데이터 정책 (출처·기준일·계산 방법·정정 절차) ---------------------
{
  const R = '../';
  const title = `데이터 정책 · 출처와 갱신 기준 | ${NAME}`;
  const desc = `${NAME}가 사용하는 합격률·시험일정·선임 기준·연봉 데이터의 공식 출처, 기준일, 계산 방법, 갱신 주기와 오류 정정 절차를 안내합니다.`;
  const sch = fs.existsSync('data/schedule.json') ? JSON.parse(fs.readFileSync('data/schedule.json', 'utf8')) : {};
  const man = fs.existsSync('data/manual-stats.json') ? JSON.parse(fs.readFileSync('data/manual-stats.json', 'utf8')) : {};
  const sal = fs.existsSync('data/salary.json') ? JSON.parse(fs.readFileSync('data/salary.json', 'utf8')) : { fields: {} };
  const salYear = Object.values(sal.fields)[0]?.year || '';
  const rows = [
    ['종목별 연도별 필기·실기 합격률', '한국산업인력공단 산업인력 국가기술자격 통계 정보 (공공데이터포털 오픈 API)', `${asOf} 조회 · ${stats.baseYY || ''}년까지 최근 5년`, '연 1회 (통계 공개 후)', '자격증 허브, 종목 상세'],
    ['국가기술자격 시험일정', '한국산업인력공단 국가자격 시험일정 조회 서비스 (공공데이터포털 오픈 API)', `${(sch.fetchedAt || '').slice(0, 10)} 조회`, '수시 (공고·변경 시)', '시험일정'],
    ['나무의사 회차별 합격 현황', '수목진료전문가 누리집 응시합격현황 (한국산림재난안전기술공단)', `${man['tree-doctor']?.fetchedAt || ''} 확인 · 최근 5회`, '연 1회 (시험 결과 발표 후)', '나무의사'],
    ['소방시설관리사 최종 합격자 수', '소방청 알림/소식 › 공지사항 (최종 합격자 공지)', `${man['fire-facility-manager']?.finalsFetchedAt || ''} 확인`, '연 1회 (최종 합격자 발표 후)', '소방시설관리사'],
    ['안전관리자 선임 기준', '산업안전보건법 시행령 별표 3', '개정 2024. 6. 25.', '법령 개정 시', '선임 기준'],
    ['전기안전관리자 선임 기준', '전기안전관리법 시행규칙 별표 8', '개정 2022. 4. 22., 시행 2023. 4. 23.', '법령 개정 시', '선임 기준'],
    ['소방안전관리자 선임 기준', '화재의 예방 및 안전관리에 관한 법률 시행령 별표 4', '개정 2024. 5. 7.', '법령 개정 시', '선임 기준'],
    ['위험물안전관리자 선임 기준', '위험물안전관리법 시행령 별표 6', '국가법령정보센터 현행본', '법령 개정 시', '선임 기준'],
    ['기사·산업기사 응시자격', '국가기술자격 응시자격 기준(큐넷 안내), 학점인정 등에 관한 법률 및 교육부 질의회답', '팀 검수 후 게시', '제도 변경 시', '응시자격'],
    ['시험 과목·합격 기준', '한국산업인력공단 출제기준·시행 공고, 각 시행기관 공고', '종목별 검수 후 게시', '출제기준 변경 시', '종목 상세'],
    ['분야별 연봉 분포', `${sal.source || '임금직업포털'}`, `${salYear}년 조사`, '연 1회 (조사 공개 후)', '취업·연봉'],
  ];
  const sec = (id, h, body) => `<section class="el-sec" id="${id}"><h2>${h}</h2>${body}</section>`;
  write('data-policy/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/data-policy/' })}
${crumbLd([['홈', '/'], ['데이터 정책', '/data-policy/']])}
${FONT}
<link rel="stylesheet" href="${R}assets/hub.css">
${FOOTER_CSS(R)}
<link rel="stylesheet" href="${R}assets/elig.css">
<style>.dp-principles{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.dp-principles div{border:1px solid var(--line);border-radius:8px;padding:16px;background:#fff}.dp-principles b{display:block;font-size:15.5px;margin-bottom:4px;color:var(--navy)}.dp-principles span{font-size:13.5px;color:var(--muted);line-height:1.6}.el-table td:first-child{font-weight:700;color:#1b1f29}.el-sec ul{margin:0;padding-left:20px;font-size:14.5px;color:#384054}.el-sec li{margin:6px 0;line-height:1.7}.el-sec p{font-size:14.5px;color:#384054;line-height:1.75}@media(max-width:960px){.dp-principles{grid-template-columns:1fr 1fr}.el-table{display:block;overflow-x:auto}}@media(max-width:600px){.dp-principles{grid-template-columns:1fr}}</style>
</head><body>
${HEADER(R, '', '', 'consult/?from=header')}
<section class="hero"><div class="wrap">
  <div class="crumb"><a href="${R}">홈</a> › 데이터 정책</div>
  <h1>데이터 정책</h1>
  <p>자격 인사이트의 숫자와 기준이 어디에서 왔는지, 언제 확인했는지, 어떻게 계산했는지 투명하게 공개해요.</p>
</div></section>
<main class="wrap" style="padding-bottom:50px">
${sec('principles', '네 가지 원칙', `<div class="dp-principles">
  <div><b>공식 출처만</b><span>정부·공공기관의 통계, 오픈 API, 법령 원문만 사용해요. 출처가 서로 다르면 공식 자료를 우선해요.</span></div>
  <div><b>출처와 기준일 표기</b><span>모든 숫자 옆에 출처와 조회·조사 시점을 함께 적어요.</span></div>
  <div><b>사람이 검수</b><span>시험 과목·응시자격·선임 기준은 팀이 원문과 대조한 뒤 게시해요.</span></div>
  <div><b>틀리면 바로 정정</b><span>오류가 확인되면 신속히 고치고 수정일을 남겨요.</span></div>
</div>`)}
${sec('sources', '데이터별 출처와 기준일', `<table class="el-table"><thead><tr><th>데이터</th><th>출처</th><th>기준</th><th>갱신 주기</th><th>쓰이는 곳</th></tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>
<p class="src-note">법령은 국가법령정보센터(law.go.kr) 현행 원문을, 공공데이터는 공공데이터포털(data.go.kr)의 공개 데이터를 이용해요. 공공데이터는 각 제공기관이 정한 이용허락 범위 안에서 사용해요.</p>`)}
${sec('method', '계산 방법', `<ul>
  <li><b>합격률</b> = 합격자 수 ÷ 응시자 수 × 100이며, 소수 첫째 자리까지 반올림해요. 접수자가 아니라 실제 응시자를 기준으로 해요.</li>
  <li><b>최근 5년 평균</b>은 연도별 합격률을 단순 평균한 값이에요. 응시자 수로 가중하지 않아요.</li>
  <li><b>나무의사</b>는 1차는 1차 응시자 대비, 2차는 2차 응시자 대비 합격률이에요. "1차 응시자 대비 최종 합격자" 기준과는 숫자가 크게 달라요.</li>
  <li><b>소방시설관리사</b>는 공식 회차별 통계를 확보하기 전까지 소방청이 공지한 최종 합격자 수만 보여 줘요.</li>
  <li><b>연봉</b>은 해당 직업 종사자 전체의 연봉 분포(하위 25%, 중위값, 상위 25%)예요. 자격증 보유자만의 연봉이 아니며, 경력·지역·사업장 규모에 따라 차이가 커요.</li>
  <li><b>선임 기준</b>은 법령 별표를 이해하기 쉽게 요약한 것이에요. 업종 분류나 예외 조항은 원문으로 최종 확인해야 해요.</li>
</ul>`)}
${sec('update', '갱신과 자동화', `<ul>
  <li>합격률과 시험일정은 공공데이터포털 오픈 API에서 자동으로 수집하고, 각 페이지에 조회일을 표시해요.</li>
  <li>API 장애 등으로 새 데이터를 받지 못하면 직전에 확인한 데이터를 그대로 유지해요.</li>
  <li>시험일정의 "완료·진행 중·D-day" 표시는 방문자 기기의 오늘 날짜로 계산돼요.</li>
  <li>문서 초안 작성과 데이터 정리에 자동화 도구를 쓸 수 있지만, 게시 전에는 멘토가 원문과 대조해 검수해요.</li>
</ul>`)}
${sec('correction', '오류 신고와 정정', `<p>잘못된 숫자나 바뀐 기준을 발견하셨다면 알려 주세요. 확인 후 신속히 고치고, 칼럼은 본문에 수정일을 표시해요.</p>
<ul>
  <li>대표 연락처: ${esc(BIZ.phone || '')}</li>
  <li>온라인: <a href="${R}consult/?from=data-policy" style="text-decoration:underline">상담 신청</a> 양식의 "궁금한 점"에 오류 내용을 적어 주세요.</li>
</ul>`)}
${sec('disclaimer', '꼭 알아 두세요', `<p>${NAME}는 공공기관이 아닌 민간 교육정보·상담 서비스예요. 원서 접수, 응시자격 판단, 선임 신고 등 중요한 결정 전에는 큐넷(q-net.or.kr), 국가법령정보센터(law.go.kr), 각 시행기관의 최신 공고를 반드시 확인하세요.</p>`)}
</main>
${siteFooter(R)}
</body></html>`);
}

// 3-0h) 담당 멘토 소개 (명함) --------------------------------------------
{
  const R = '../';
  const title = `담당 멘토 소개 · 학점은행제 학습설계 멘토 | ${NAME}`;
  const desc = `기사·산업기사 응시자격과 학점은행제 학습설계를 상담하는 ${NAME} 담당 멘토 ${MANAGERS.map(m => m.name).join('·')}을 소개합니다.`;
  const colsBy = m => COLUMNS.filter(x => managerOf(x.author) === m);
  const cardHtml = m => {
    const cols = colsBy(m);
    return `<div class="bc-item" id="${m.id}">
  <article class="bc" aria-label="${esc(m.name)} 멘토 명함">
    <div class="bc-photo"><img src="${R}assets/managers/${m.id}-480.webp" srcset="${R}assets/managers/${m.id}-480.webp 480w, ${R}assets/managers/${m.id}-960.webp 960w" sizes="(max-width:700px) calc(100vw - 40px), 270px" alt="${esc(m.name)} 멘토" width="480" height="600" decoding="async"></div>
    <div class="bc-main">
      <div class="bc-top"><span class="bc-logo">${LOGO(R)}</span><span class="bc-years">${m.years}년 차</span></div>
      <div class="bc-name"><h2>${esc(m.name)}</h2><span>멘토</span></div>
      <p class="bc-role">${esc(m.title)}</p>
      <hr class="bc-line">
      <ul class="bc-areas">${m.areas.map(a => `<li>${esc(a)}</li>`).join('')}</ul>
      <p class="bc-intro">${esc(m.intro)}</p>
      <div class="bc-foot"><a href="tel:${esc((m.phone || BIZ.phone || '').replace(/[^0-9]/g, ''))}"><b>T</b> ${esc(m.phone || BIZ.phone || '')}</a>${m.email ? `<a href="mailto:${esc(m.email)}"><b>E</b> ${esc(m.email)}</a>` : ''}<span><b>W</b> ${esc(cfg.site.displayUrl || '')}</span></div>
    </div>
  </article>
  <div class="bc-actions">
    <a class="btn" href="${R}consult/?manager=${encodeURIComponent(m.name)}&from=managers">${esc(m.name)} 멘토에게 상담 신청</a>
    ${cols.length ? `<div class="bc-cols"><b>쓴 칼럼</b>${cols.slice(0, 3).map(x => `<a href="${R}columns/${x.slug}/">${esc(x.title)}</a>`).join('')}</div>` : ''}
  </div>
</div>`;
  };
  write('managers/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/managers/' })}
${crumbLd([['홈', '/'], ['담당 멘토', '/managers/']])}
${ld({ '@context': 'https://schema.org', '@graph': MANAGERS.map(m => ({ '@type': 'Person', '@id': `${SITE}/managers/#${m.id}`, name: m.name, jobTitle: m.title, description: m.intro, image: SITE + m.photo, knowsAbout: m.areas, worksFor: { '@type': 'Organization', '@id': SITE + '/#org', name: NAME, url: SITE + '/' } })) })}
${FONT}
<link rel="stylesheet" href="${R}assets/hub.css">
${FOOTER_CSS(R)}
<link rel="stylesheet" href="${R}assets/elig.css">
<style>
.mg-list{display:flex;flex-direction:column;align-items:center;gap:34px;margin:34px 0 16px}
.bc-item{width:100%;max-width:760px}
.bc{display:grid;grid-template-columns:270px 1fr;aspect-ratio:9/5;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 2px 4px rgba(20,33,61,.06),0 18px 40px rgba(20,33,61,.12);position:relative}
.bc::before{content:"";position:absolute;left:270px;top:0;bottom:0;width:6px;background:linear-gradient(180deg,var(--accent),#ff9a5c)}
.bc::after{content:"";position:absolute;right:-46px;bottom:-46px;width:150px;height:150px;border-radius:50%;border:22px solid rgba(242,107,29,.10);pointer-events:none}
.bc-photo{background:#e9edf4}
.bc-photo img{display:block;width:100%;height:100%;object-fit:cover;object-position:center 18%}
.bc-main{padding:26px 30px 22px 38px;display:flex;flex-direction:column;min-width:0;position:relative;z-index:1}
.bc-top{display:flex;justify-content:space-between;align-items:center}
.bc-logo{display:flex;align-items:center;gap:7px;font-size:13px;font-weight:800;color:var(--navy)}
.bc-logo img{height:26px;width:auto;display:block}
.bc-years{font-size:12px;font-weight:800;color:#fff;background:var(--navy);border-radius:999px;padding:3px 10px}
.bc-name{display:flex;align-items:baseline;gap:8px;margin-top:auto}
.bc-name h2{margin:0;font-size:34px;letter-spacing:2px;color:#1b1f29;line-height:1.1}
.bc-name span{font-size:15px;font-weight:700;color:var(--muted)}
.bc-role{margin:6px 0 0;font-size:14.5px;font-weight:700;color:var(--accent)}
.bc-line{border:0;height:1px;background:var(--line);margin:14px 0 12px;width:100%}
.bc-areas{list-style:none;margin:0;padding:0;display:grid;gap:4px}
.bc-areas li{position:relative;padding-left:14px;font-size:13.5px;color:#384054;line-height:1.5}
.bc-areas li::before{content:"";position:absolute;left:0;top:.55em;width:6px;height:6px;border-radius:1px;background:var(--navy)}
.bc-intro{margin:10px 0 0;font-size:13px;line-height:1.6;color:var(--muted);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.bc-foot{display:flex;flex-wrap:wrap;gap:4px 18px;margin-top:auto;padding-top:12px;font-size:12.5px;color:#5f6675;letter-spacing:.02em}
.bc-foot a{color:inherit}.bc-foot a:hover{color:var(--navy)}
/* 명함 PNG 저장용 화면: /managers/?card=<id>  (해당 명함만, 그림자·모서리 없이) */
html.bc-export body{margin:0;background:#fff;overflow:hidden}
html.bc-export body > *:not(main),html.bc-export main > *:not(.mg-list),html.bc-export .bc-item:not(.on),html.bc-export .bc-actions{display:none!important}
html.bc-export main{padding:0!important;margin:0!important;max-width:none!important}
html.bc-export .mg-list{margin:0;gap:0;display:block}
html.bc-export .bc-item{max-width:none;width:760px}
html.bc-export .bc{border-radius:0;box-shadow:none;width:760px;height:422px;aspect-ratio:auto}
.bc-foot b{color:var(--accent);margin-right:3px}
.bc-actions{display:flex;align-items:flex-start;gap:14px;margin-top:14px;flex-wrap:wrap}
.bc-cols{flex:1;min-width:220px;font-size:14px}
.bc-cols b{display:block;font-size:12.5px;color:var(--muted);margin-bottom:2px}
.bc-cols a{display:block;color:#c24e0c;text-decoration:underline;padding:2px 0}
.mg-how{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.mg-how div{border:1px solid var(--line);border-radius:8px;padding:16px;background:#fff}
.mg-how b{display:block;font-size:15.5px;margin-bottom:4px}
.mg-how span{font-size:14px;color:var(--muted);line-height:1.6}
@media(max-width:700px){.bc{grid-template-columns:1fr;aspect-ratio:auto}.bc::before{left:0;right:0;top:auto;bottom:auto;width:auto;height:6px}.bc-photo img{aspect-ratio:4/3;object-position:center 22%}.bc-photo{position:relative}.bc::before{top:calc((100vw - 40px) * .75)}.bc-main{padding:22px 22px 18px}.bc-name{margin-top:14px}.bc-intro{-webkit-line-clamp:unset}.bc-foot{flex-direction:column;gap:2px;margin-top:14px}.mg-how{grid-template-columns:1fr}.bc-actions .btn{width:100%}}
</style>
</head><body>
${HEADER(R, 'managers', '', 'consult/?from=header')}
<section class="hero"><div class="wrap">
  <div class="crumb"><a href="${R}">홈</a> › 담당 멘토</div>
  <h1>담당 멘토 소개</h1>
  <p>학점은행제 학습설계 경력 7~10년 차 멘토 4명이 응시자격 확인부터 이수 계획, 시험 일정까지 함께 챙겨요.</p>
</div></section>
<main class="wrap" style="padding-bottom:50px">
  <div class="mg-list">${MANAGERS.map(cardHtml).join('\n')}</div>
  <script>(()=>{const id=new URLSearchParams(location.search).get('card');if(!id)return;const el=document.getElementById(id);if(!el)return;document.documentElement.classList.add('bc-export');el.classList.add('on');})();</script>
  <section class="el-sec">
    <h2>상담은 이렇게 도와드려요</h2>
    <div class="mg-how">
      <div><b>응시요건 확인</b><span>최종 학력, 이수 학점, 경력으로 지금 응시할 수 있는지 먼저 확인해요.</span></div>
      <div><b>학점은행제 이수 계획</b><span>부족한 학점을 계산하고 일상에서 무리 없는 과목 구성을 함께 짜요.</span></div>
      <div><b>시험 일정까지 관리</b><span>학점인정 신청 시기와 목표 시험 회차를 맞춰 빠뜨리는 단계가 없게 해요.</span></div>
    </div>
  </section>
  <div class="cta"><div><h2>어느 멘토와 상담할지 고민된다면</h2><p>상담을 신청하시면 목표 자격과 상황에 맞는 멘토가 연락드려요.</p></div><a class="btn" href="${R}consult/?from=managers">무료 상담 신청 →</a></div>
</main>
${siteFooter(R)}
</body></html>`);
}

// 3-1) 개인정보처리방침 ------------------------------------------------
{
  const R = '../';
  const title = `개인정보처리방침 | ${NAME}`;
  const desc = `${BIZ.name}(${NAME})의 개인정보 처리 목적, 항목, 보유 기간, 처리위탁과 국외 이전, 정보주체의 권리를 안내합니다.`;
  const sec = (h, body) => `<section class="pv"><h2>${h}</h2>${body}</section>`;
  const ul = items => `<ul>${items.map(x => `<li>${x}</li>`).join('')}</ul>`;
  const body = [
    `<p class="pv-lead">${esc(BIZ.name)}(이하 "회사")는 "${NAME}"(${esc(cfg.site.displayUrl)}) 서비스를 운영하면서 「개인정보 보호법」에 따라 이용자의 개인정보를 보호하고 관련 고충을 원활하게 처리하기 위해 다음과 같이 개인정보처리방침을 둡니다.</p>`,
    sec('1. 개인정보의 처리 목적', `<p>회사는 다음 목적으로만 개인정보를 처리하며, 목적이 바뀌면 별도 동의를 받는 등 필요한 조치를 합니다.</p>${ul(['자격 취득·응시자격·학습 방법에 관한 무료 상담 신청 접수와 상담 연락', '상담 이력 관리와 문의 응대'])}`),
    sec('2. 처리하는 개인정보 항목과 수집 방법', ul(['필수 항목: 연락처(휴대전화 번호)', '선택 항목: 이름, 관심 자격, 최종 학력, 연락 희망 시간, 문의 내용', '자동 기록: 상담을 신청한 페이지 주소(신청 직전에 보던 페이지 포함), 최초 방문 페이지와 유입 경로(접속 전 사이트: 검색 서비스, AI 서비스, 카카오톡 채널 등), 신청 일시', '수집 방법: 사이트의 상담 신청 양식에 이용자가 직접 입력']) + '<p>회사는 만 14세 미만 아동의 개인정보를 수집하지 않습니다.</p>'),
    sec('3. 개인정보의 보유 및 이용 기간', `<p>상담 신청 정보는 <b>${esc(BIZ.retention)}</b> 동안 보유한 뒤 지체 없이 파기합니다. 이용자가 삭제를 요청하면 즉시 파기합니다. 다른 법령에 따라 보존해야 하는 경우에는 그 기간 동안 보관합니다.</p>`),
    sec('4. 개인정보의 제3자 제공', '<p>회사는 이용자의 개인정보를 제3자에게 제공하지 않습니다. 앞으로 제공이 필요해지면 제공받는 자, 목적, 항목, 보유 기간을 알리고 별도 동의를 받습니다.</p>'),
    sec('5. 개인정보 처리업무의 위탁 및 국외 이전', `<p>회사는 상담 신청 정보를 저장하고 담당자에게 알림을 보내기 위해 다음과 같이 업무를 위탁하며, 이 과정에서 개인정보가 국외 서버에 저장될 수 있습니다.</p>
<table><tbody>
<tr><th>수탁자(이전받는 자)</th><td>Google LLC</td></tr>
<tr><th>위탁 업무</th><td>상담 신청 정보 저장(Google 스프레드시트), 담당자 알림 메일 발송</td></tr>
<tr><th>이전 국가</th><td>미국 등 Google 데이터센터 소재 국가</td></tr>
<tr><th>이전 일시 및 방법</th><td>상담 신청 시 정보통신망을 통해 전송</td></tr>
<tr><th>이전 항목</th><td>연락처, 이름, 관심 자격, 최종 학력, 연락 희망 시간, 문의 내용, 신청 페이지 주소, 최초 방문 페이지, 유입 경로, 신청 일시</td></tr>
<tr><th>보유 및 이용 기간</th><td>위 3번의 보유 기간과 같음(위탁 계약 종료 시까지)</td></tr>
<tr><th>수탁자 연락처</th><td><a href="https://support.google.com/policies/contact/general_privacy_form" rel="nofollow">Google 개인정보 문의</a></td></tr>
</tbody></table>
<p>국외 이전을 원하지 않으면 상담 신청 양식 대신 대표 연락처(${esc(BIZ.phone)})로 직접 문의하실 수 있습니다.</p>`),
    sec('6. 개인정보의 파기 절차 및 방법', ul(['보유 기간이 지나거나 처리 목적이 달성된 개인정보는 지체 없이 파기합니다.', '전자 파일은 복구할 수 없는 방법으로 삭제하고, 종이 문서는 분쇄하거나 소각합니다.'])),
    sec('7. 정보주체의 권리와 행사 방법', `<p>이용자는 언제든지 자신의 개인정보 열람, 정정, 삭제, 처리정지를 요구할 수 있습니다. 아래 개인정보 보호책임자에게 전화로 요청하시면 지체 없이 조치합니다. 법정대리인이나 위임을 받은 사람을 통해서도 요청할 수 있습니다.</p>`),
    sec('8. 개인정보의 안전성 확보 조치', ul(['상담 신청 정보는 접근 권한이 있는 담당자만 열람할 수 있도록 관리합니다.', '계정 비밀번호와 2단계 인증 등으로 저장 공간에 대한 접근을 통제합니다.', '개인정보를 다루는 담당자를 최소한으로 지정합니다.'])),
    sec('9. 쿠키 등 자동 수집 장치', '<p>회사는 이용자를 식별하는 쿠키나 방문 분석 도구를 사용하지 않습니다. 다만 상담 신청 경로를 파악하기 위해 이용자의 브라우저 임시 저장소(세션 저장소)에 최초 방문 페이지와 유입 경로를 기록하며, 브라우저 탭을 닫으면 삭제됩니다. 이 정보는 이용자가 상담 신청 양식을 보낼 때에만 위 2항의 자동 기록 항목으로 함께 전송되고, 방문만 한 경우에는 회사로 전송되거나 저장되지 않습니다. 앞으로 다른 방식을 사용하게 되면 이 방침을 개정해 알립니다.</p>'),
    sec('10. 개인정보 보호책임자', `<table><tbody><tr><th>개인정보 보호책임자</th><td>${esc(BIZ.privacyOfficer)}</td></tr><tr><th>연락처</th><td>${esc(BIZ.phone)}</td></tr></tbody></table>`),
    sec('11. 권익침해 구제 방법', `<p>개인정보 침해에 대한 신고나 상담이 필요하면 아래 기관에 문의할 수 있습니다.</p>${ul(['개인정보분쟁조정위원회: 1833-6972 (www.kopico.go.kr)', '개인정보침해신고센터: 국번 없이 118 (privacy.kisa.or.kr)', '대검찰청: 국번 없이 1301 (www.spo.go.kr)', '경찰청: 국번 없이 182 (ecrm.police.go.kr)'])}`),
    sec('12. 개인정보처리방침의 시행 및 변경', `<p>이 개인정보처리방침은 <b>${esc(BIZ.privacyEffective)}</b>부터 적용됩니다. 내용이 바뀌면 시행 7일 전부터 이 페이지에 알립니다.</p>${ul(['2026-12-16 시행: 상담 신청 경로(신청 직전에 보던 페이지, 최초 방문 페이지, 유입 경로)를 자동 기록하는 항목과 브라우저 세션 저장소 사용 안내를 추가했습니다.', '2026-12-02 시행: 최초 제정'])}`),
  ].join('\n');
  write('privacy/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/privacy/' })}
${FONT}
<link rel="stylesheet" href="${R}assets/hub.css">
${FOOTER_CSS(R)}
<style>.pv-wrap{max-width:860px}.pv-lead{font-size:15.5px;color:#384054}.pv{background:#fff;border:1px solid var(--line);border-radius:8px;padding:22px 24px;margin:14px 0}.pv h2{font-size:18px;margin:0 0 10px}.pv p,.pv li{font-size:14.5px;color:#384054}.pv ul{padding-left:20px;margin:6px 0}.pv table{width:100%;border-collapse:collapse;font-size:14px;margin:8px 0}.pv th,.pv td{border:1px solid var(--line);padding:9px 12px;text-align:left;vertical-align:top}.pv th{background:#f3f5f9;width:32%;font-weight:700;color:#384054}.pv a{text-decoration:underline}</style>
</head><body>
${HEADER(R, '', '', 'consult/?from=header')}
<section class="hero"><div class="wrap pv-wrap"><div class="crumb"><a href="${R}">홈</a> › 개인정보처리방침</div><h1>개인정보처리방침</h1><p>시행일 ${esc(BIZ.privacyEffective)}</p></div></section>
<main class="wrap pv-wrap">
${body}
</main>
${siteFooter(R)}
</body></html>`);
}

// 3-1) 카카오톡 채널 소식 초안 (검색 제외, 사이트맵·메뉴에 넣지 않음) ---------------------
// 소식 작성 화면에는 API 로 글을 올릴 수 없어서, 발행한 칼럼마다 붙여 넣을 제목·본문·링크를 복사 버튼과 함께 만들어 둡니다.
let KN_CSS = '', KN_JS = ''; // 채널 초안 페이지(카카오·블로그·카페)가 함께 쓰는 스타일과 복사 버튼 스크립트
{
  const R = '../';
  const title = `카카오톡 채널 소식 초안 | ${NAME}`;
  const desc = '발행한 칼럼을 카카오톡 채널 소식에 올릴 때 붙여 넣는 글입니다.';
  const MAX = 2200; // 카카오톡 채널 소식 본문 글자 수 제한
  const answerOf = x => { const m = String(x.body).replace(/\r\n/g, '\n').match(/^:::[ \t]*answer[^\n]*\n([\s\S]*?)\n:::[ \t]*$/m); return m ? mdPlain(m[1]) : String(x.description || ''); };
  const tagOf = t => '#' + String(t).replace(/[()·\s]/g, '');
  const posts = COLUMNS.slice(0, 30).map((x, i) => {
    const url = `${SITE}/columns/${x.slug}/?utm_source=kakao&utm_medium=channel&utm_campaign=news`;
    const tags = [...new Set([...x.category, ...x.certs.map(certBySlug).filter(Boolean).map(c => c.name)])].slice(0, 4).map(tagOf).join(' ');
    const head = `[자격 칼럼] ${x.title}`;
    const bodyText = [answerOf(x), '', `전체 내용 보기: ${url}`, ...(tags ? ['', tags] : [])].join('\n');
    const tagList = [...new Set([...x.category, ...x.certs.map(certBySlug).filter(Boolean).map(c => c.name)])].slice(0, 3);
    const img = makeColumnImages({ slug: x.slug, title: x.title, tags: tagList, mentor: managerOf(x.author) });
    return { i, x, url, head, bodyText, img };
  });
  const card = p => `<section class="kn-card">
  <div class="kn-meta">${p.x.date}${p.x.author ? ` · ${esc(p.x.author)}` : ''} · <a href="${R}columns/${p.x.slug}/" target="_blank" rel="noopener">칼럼 열어 보기</a></div>
  <h2>${esc(p.x.title)}</h2>
  ${p.img ? `<div class="kn-img"><img src="${R}assets/og/${p.x.slug}-card.png?v=${p.img.v}" alt="" width="140" height="140" loading="lazy"><div><b>카드형 소식 이미지</b><span>1080×1080 (1:1)</span><a class="kn-btn" href="${R}assets/og/${p.x.slug}-card.png?v=${p.img.v}" download="${p.x.slug}-card.png">이미지 받기</a></div></div>` : ''}
  <div class="kn-row"><label for="t${p.i}">소식 제목 <small>블로그형에서 사용</small></label><button type="button" class="kn-btn" data-copy="#t${p.i}">복사</button></div>
  <input id="t${p.i}" readonly value="${esc(p.head)}">
  <div class="kn-row"><label for="b${p.i}">본문 <small class="${p.bodyText.length > MAX ? 'over' : ''}">${p.bodyText.length.toLocaleString('ko-KR')} / ${MAX.toLocaleString('ko-KR')}자</small></label><button type="button" class="kn-btn" data-copy="#b${p.i}">복사</button></div>
  <textarea id="b${p.i}" readonly rows="7">${esc(p.bodyText)}</textarea>
  <div class="kn-row"><label for="l${p.i}">링크</label><button type="button" class="kn-btn" data-copy="#l${p.i}">복사</button></div>
  <input id="l${p.i}" readonly value="${esc(p.url)}">
</section>`;
  const css = KN_CSS = '.kn-wrap{max-width:860px}.kn-how{background:#fff;border:1px solid var(--line);border-radius:8px;padding:18px 22px;margin:16px 0}.kn-how h2{font-size:17px;margin:0 0 8px}.kn-how ol{margin:0 0 10px;padding-left:20px;font-size:14.5px;color:#384054;line-height:1.8}.kn-how p{margin:6px 0 0;font-size:13.5px;color:#5f6675;line-height:1.7}.kn-how a{color:#c24e0c;text-decoration:underline}'
    + '.kn-card{background:#fff;border:1px solid var(--line);border-radius:8px;padding:20px 22px;margin:14px 0}.kn-card h2{font-size:18px;margin:2px 0 12px;line-height:1.5}.kn-meta{font-size:13px;color:#5f6675}.kn-meta a{color:#c24e0c;text-decoration:underline}'
    + '.kn-row{display:flex;align-items:center;justify-content:space-between;margin:12px 0 6px}.kn-row label{font-weight:700;font-size:14px}.kn-row small{font-weight:600;color:#5f6675;margin-left:6px}.kn-row small.over{color:#b4372a}'
    + '.kn-card input,.kn-card textarea{width:100%;border:1px solid #cfd5e0;border-radius:6px;padding:10px 12px;font:inherit;font-size:14.5px;line-height:1.7;color:#1b1f29;background:#f9fafc;resize:vertical}'
    + '.kn-img{display:flex;gap:16px;align-items:center;margin:14px 0 4px}.kn-img img{width:140px;height:140px;border-radius:8px;border:1px solid var(--line);flex:none}.kn-img b{display:block;font-size:14px}.kn-img span{display:block;font-size:13px;color:#5f6675;margin:2px 0 10px}.kn-img .kn-btn{display:inline-block;text-decoration:none}.kn-btn{font:inherit;font-size:13.5px;font-weight:700;border:0;border-radius:8px;padding:7px 14px;background:var(--accent);color:#fff;cursor:pointer}.kn-btn.ok{background:#1f7a4d}.kn-empty{background:#fff;border:1px dashed #cfd5e0;border-radius:8px;padding:30px;text-align:center;color:#5f6675}';
  const js = KN_JS = "document.addEventListener('click',function(e){var b=e.target.closest('[data-copy]');if(!b)return;var el=document.querySelector(b.getAttribute('data-copy'));var done=function(){b.textContent='복사됨';b.classList.add('ok');setTimeout(function(){b.textContent='복사';b.classList.remove('ok')},1600)};var fb=function(){el.focus();el.select();try{document.execCommand('copy');done()}catch(_){}};if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(el.value).then(done,fb)}else{fb()}});";
  write('kakao-news/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/kakao-news/', index: false })}
${FONT}
<link rel="stylesheet" href="${R}assets/hub.css">
${FOOTER_CSS(R)}
<style>${css}</style>
</head><body>
${HEADER(R, '', '', 'consult/?from=header')}
<section class="hero"><div class="wrap kn-wrap"><div class="crumb"><a href="${R}">홈</a> › 카카오톡 채널 소식 초안</div><h1>카카오톡 채널 소식 초안</h1><p>발행한 칼럼마다 소식에 붙여 넣을 글을 만들어 두었어요. 복사 버튼으로 가져가세요.</p></div></section>
<main class="wrap kn-wrap">
<div class="kn-how"><h2>올리는 방법 (카드형 소식)</h2>
<ol><li><a href="https://center-pf.kakao.com/" target="_blank" rel="noopener">카카오톡 채널 관리자센터</a> → 소식 → 새 소식 만들기에서 <b>카드형</b>을 고릅니다.</li><li>아래 카드에서 <b>이미지 받기</b>로 받은 이미지를 첨부합니다. 이 이미지가 소식의 대표 이미지와 목록 썸네일이 됩니다.</li><li><b>본문</b>을 복사해 붙여 넣고, <b>링크</b>를 복사해 링크 칸에 붙여 넣은 뒤 연결 상태를 확인합니다.</li><li>발행 옵션과 공개 설정(예약 발행)을 정하고 등록합니다.</li></ol>
<p>블로그형으로 올릴 때는 <b>소식 제목</b>과 본문을 붙여 넣고, 첨부에서 <b>링크</b>를 고르세요(블로그형은 첨부를 한 가지만 고를 수 있어 이미지와 링크를 같이 쓸 수 없어요).</p>
<p>발행 옵션의 <b>AI 콘텐츠 표시</b>는 팀에서 정한 기준대로 설정하세요. 본문은 최대 ${MAX.toLocaleString('ko-KR')}자, 링크는 1개까지 넣을 수 있어요. 소식 사진은 1:1 비율에 720×720px 이상을 권장해요. 이 페이지는 검색에 노출되지 않고, 칼럼을 발행하면 자동으로 갱신돼요.</p></div>
${posts.length ? posts.map(card).join('\n') : '<div class="kn-empty">아직 발행한 칼럼이 없어요.</div>'}
</main>
${siteFooter(R)}
<script>${js}</script>
</body></html>`);
}

// 3-2) 네이버 블로그·카페 초안 (검색 제외, 사이트맵·메뉴에 넣지 않음) -----------------------
// 블로그는 칼럼 요약형, 카페는 운영자 FAQ(Q&A)형으로 칼럼마다 붙여 넣을 글과 이미지를 만들어 둡니다.
{
  const R = '../';
  const title = `네이버 블로그·카페 초안 | ${NAME}`;
  const desc = '발행한 칼럼을 네이버 블로그와 카페에 올릴 때 붙여 넣는 글입니다.';
  const blocks = (body, type) => [...String(body).replace(/\r\n/g, '\n').matchAll(new RegExp(`^:::[ \\t]*${type}[^\\n]*\\n([\\s\\S]*?)\\n:::[ \\t]*$`, 'gm'))].map(m => m[1].trim());
  const answerOf = x => { const a = blocks(x.body, 'answer')[0]; return a ? mdPlain(a) : String(x.description || ''); };
  const factsOf = x => blocks(x.body, 'facts').flatMap(b => b.split('\n')).map(l => l.split('|').map(s => s.trim()).filter(Boolean)).filter(p => p.length >= 2).slice(0, 4).map(p => `· ${p[0]}: ${p[1]}${p[2] ? ` (${p[2]})` : ''}`);
  const headingsOf = x => [...String(x.body).matchAll(/^## (.+)$/gm)].map(m => mdPlain(m[1])).filter(h => !/^자주 묻는 질문$/.test(h)).slice(0, 5);
  const sourceOf = x => { const s = blocks(x.body, 'source')[0]; return s ? mdPlain(s) : ''; };
  const faqOf = x => blocks(x.body, 'faq').flatMap(b => b.split(/\n\s*\n/)).map(g => { const q = g.match(/^Q\.\s*([\s\S]*?)\nA\.\s*([\s\S]*)$/); return q ? [mdPlain(q[1]), mdPlain(q[2])] : null; }).filter(Boolean).slice(0, 3);
  const tagOf = t => '#' + String(t).replace(/[()·\s]/g, '');
  const posts = COLUMNS.slice(0, 30).map((x, i) => {
    const link = m => `${SITE}/columns/${x.slug}/?utm_source=naver_${m}`;
    const tagNames = [...new Set([...x.category, ...x.certs.map(certBySlug).filter(Boolean).map(c => c.name)])];
    const tags = tagNames.slice(0, 5).map(tagOf).join(' ');
    const ans = answerOf(x), facts = factsOf(x), heads = headingsOf(x), src = sourceOf(x), faqs = faqOf(x);
    const blogUrl = link('blog'), cafeUrl = link('cafe');
    const blog = [ans, '',
      ...(facts.length ? ['■ 핵심만 정리', ...facts, ''] : []),
      ...(heads.length ? ['■ 이 글에서 다루는 내용', ...heads.map(h => `- ${h}`), ''] : []),
      ...(src ? [`※ ${src}`, ''] : []),
      `작성: ${x.author || '자격 인사이트 편집팀'} · 자격 인사이트(자격인사이트.kr)`, '',
      '▼ 공식 출처와 표, 사례까지 정리한 전체 글은 아래 링크에서 볼 수 있어요.'].join('\n'); // 링크는 따로 복사: 편집기에 링크만 붙여 넣으면 썸네일 링크 카드가 됩니다
    const cafe = [`Q. ${x.title}`, `A. ${ans}`, '',
      ...(faqs.length ? ['▶ 함께 자주 받는 질문', '', ...faqs.flatMap(([q, a]) => [`Q. ${q}`, `A. ${a}`, ''])] : []),
      ...(src ? [`※ ${src}`, ''] : []),
      '※ 이 글은 자격 인사이트(자격인사이트.kr) 운영진이 자주 받는 질문을 정리해 올린 글입니다.', '',
      '▼ 더 자세한 내용(표·공식 출처·사례)은 아래 링크에서 볼 수 있어요.'].join('\n');
    const img = makeColumnImages({ slug: x.slug, title: x.title, tags: tagNames.slice(0, 3), mentor: managerOf(x.author) });
    return { i, x, blogTitle: x.title, cafeTitle: `[자격 Q&A] ${x.title}`, blog, cafe, blogUrl, cafeUrl, tags, img };
  });
  const field = (id, label, val, rows) => `<div class="kn-row"><label for="${id}">${label}${rows ? ` <small>${val.length.toLocaleString('ko-KR')}자</small>` : ''}</label><button type="button" class="kn-btn" data-copy="#${id}">복사</button></div>
  ${rows ? `<textarea id="${id}" readonly rows="${rows}">${esc(val)}</textarea>` : `<input id="${id}" readonly value="${esc(val)}">`}`;
  const imgBox = (p, file, label, size) => p.img ? `<div class="kn-img"><img src="${R}assets/og/${file}?v=${p.img.v}" alt="" width="140" height="${file.endsWith('-card.png') ? 140 : 74}" loading="lazy"><div><b>${label}</b><span>${size}</span><a class="kn-btn" href="${R}assets/og/${file}?v=${p.img.v}" download="${file}">이미지 받기</a></div></div>` : '';
  const card = p => `<section class="kn-card">
  <div class="kn-meta">${p.x.date}${p.x.author ? ` · ${esc(p.x.author)}` : ''} · <a href="${R}columns/${p.x.slug}/" target="_blank" rel="noopener">칼럼 열어 보기</a></div>
  <h2>${esc(p.x.title)}</h2>
  <div class="kn-tabs"><div class="kn-tab"><h3>네이버 블로그 <small>칼럼 요약형</small></h3>
  ${imgBox(p, `${p.x.slug}.png`, '대표 이미지', '1200×630 (가로형)')}
  ${field(`bt${p.i}`, '제목', p.blogTitle)}
  ${field(`bb${p.i}`, '본문', p.blog, 12)}
  ${field(`bl${p.i}`, '링크 (본문 아래에 따로 붙여 넣기)', p.blogUrl)}
  ${p.tags ? field(`bg${p.i}`, '태그', p.tags) : ''}</div>
  <div class="kn-tab"><h3>네이버 카페 <small>운영자 Q&amp;A형</small></h3>
  ${imgBox(p, `${p.x.slug}-card.png`, '첨부 이미지 (선택)', '1080×1080 (1:1)')}
  ${field(`ct${p.i}`, '제목', p.cafeTitle)}
  ${field(`cb${p.i}`, '본문', p.cafe, 12)}
  ${field(`cl${p.i}`, '링크 (본문 아래에 따로 붙여 넣기)', p.cafeUrl)}</div></div>
</section>`;
  const css = KN_CSS + '.kn-tabs{display:grid;grid-template-columns:1fr 1fr;gap:20px}.kn-tab{min-width:0;border-top:3px solid var(--accent);padding-top:10px}.kn-tab h3{font-size:15.5px;margin:0 0 4px}.kn-tab h3 small{font-weight:600;color:#5f6675;margin-left:6px;font-size:12.5px}.kn-tab .kn-img img{width:96px;height:auto;max-height:96px;object-fit:cover}@media(max-width:820px){.kn-tabs{grid-template-columns:1fr}}.kn-wrap.wide{max-width:1180px}';
  write('channel-posts/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(desc)}">
${headTags({ title, desc, path: '/channel-posts/', index: false })}
${FONT}
<link rel="stylesheet" href="${R}assets/hub.css">
${FOOTER_CSS(R)}
<style>${css}</style>
</head><body>
${HEADER(R, '', '', 'consult/?from=header')}
<section class="hero"><div class="wrap kn-wrap wide"><div class="crumb"><a href="${R}">홈</a> › 네이버 블로그·카페 초안</div><h1>네이버 블로그·카페 초안</h1><p>발행한 칼럼마다 블로그와 카페에 붙여 넣을 글과 이미지를 만들어 두었어요. 복사 버튼으로 가져가세요.</p></div></section>
<main class="wrap kn-wrap wide">
<div class="kn-how"><h2>올리는 방법</h2>
<ol><li><b>블로그</b>: 글쓰기에서 제목과 본문을 붙여 넣고, 대표 이미지를 맨 위에 넣습니다. 그다음 줄에 <b>링크를 따로 붙여 넣고 Enter</b>를 누르면 썸네일이 있는 링크 카드가 만들어집니다. 카드가 안 만들어지면 본문 마지막 문장을 드래그해 링크 삽입(Ctrl+K)으로 링크를 걸거나, 이미지에 링크를 거세요. 태그는 태그 칸에 넣습니다.</li><li><b>카페</b>: 질문·답변 게시판에 제목과 본문을 붙여 넣고, 링크도 마지막 줄에 따로 붙여 넣습니다. 맨 아래 안내 문구(운영진이 정리한 글)는 지우지 마세요. 가상의 회원 질문처럼 쓰지 않기 위한 표시입니다.</li><li>올리기 전에 링크가 열리는지, 숫자와 출처가 칼럼과 같은지 한 번 확인합니다. 카페는 게시판 규정에 맞는 말머리와 게시판을 고르세요.</li></ol>
<p>링크 끝의 <code>utm_source</code> 표시는 어느 채널에서 들어왔는지 구분하는 값이라 지우지 마세요. 이 페이지는 검색에 노출되지 않고, 칼럼을 발행하면 자동으로 갱신돼요.</p></div>
${posts.length ? posts.map(card).join('\n') : '<div class="kn-empty">아직 발행한 칼럼이 없어요.</div>'}
</main>
${siteFooter(R)}
<script>${KN_JS}</script>
</body></html>`);

  // 브런치 초안: 칼럼 요약이 아니라, 칼럼 속 질문 하나를 골라 그 질문에 집중한 글의 뼈대를 만듭니다 (칼럼의 FAQ 한 개가 글 한 편).
  // 브런치 계정은 박가영 멘토 개인 계정이라, 작성자가 박가영 멘토인 칼럼을 먼저 보여 주고 나머지는 확인 후 쓰도록 따로 묶습니다.
  const BR_MENTOR = '박가영';
  const faqAll = x => blocks(x.body, 'faq').flatMap(b => b.split(/\n\s*\n/)).map(g => { const q = g.match(/^Q\.\s*([\s\S]*?)\nA\.\s*([\s\S]*)$/); return q ? [mdPlain(q[1]), mdPlain(q[2])] : null; }).filter(Boolean);
  const brDrafts = p => {
    const x = p.x, ans = answerOf(x), facts = factsOf(x), src = sourceOf(x);
    const url = `${SITE}/columns/${x.slug}/?utm_source=brunch`;
    const sub = `${String(x.date).slice(0, 4)}년 ${Number(String(x.date).slice(5, 7))}월 공식 자료 기준`;
    return faqAll(x).map(([q, a], j) => ({ j, q, sub, url, body: [a, '',
      '■ 큰 그림', ans, '',
      ...(facts.length ? ['■ 확인한 공식 기준', ...facts, ''] : []),
      ...(src ? [`※ ${src}`, ''] : []),
      '■ 상담하면서 자주 보는 상황', '(박가영 멘토가 직접 겪은 상황을 2~3문장으로 적어 주세요. 사실만 쓰고 합격을 보장하는 표현은 쓰지 않습니다. 이 안내 문장은 지우세요.)', '',
      '■ 더 알아보려면', '이 질문과 관련한 표와 사례, 전체 근거는 아래 칼럼에 정리해 두었습니다.', '',
      `— 자격 인사이트 ${BR_MENTOR} 멘토`].join('\n') }));
  };
  const brCard = p => {
    const ds = brDrafts(p); if (!ds.length) return '';
    return `<section class="kn-card">
  <div class="kn-meta">${p.x.date}${p.x.author ? ` · ${esc(p.x.author)}` : ''} · <a href="${R}columns/${p.x.slug}/" target="_blank" rel="noopener">칼럼 열어 보기</a></div>
  <h2>${esc(p.x.title)}</h2>
  ${imgBox(p, `${p.x.slug}.png`, '커버 이미지', '1200×630 (가로형)')}
  ${ds.map(d => `<details class="kn-q"><summary>${esc(d.q)}</summary>
  ${field(`rt${p.i}_${d.j}`, '글 제목', d.q)}
  ${field(`rs${p.i}_${d.j}`, '부제', d.sub)}
  ${field(`rb${p.i}_${d.j}`, '본문', d.body, 14)}
  ${field(`rl${p.i}_${d.j}`, '링크 (본문 아래에 따로 붙여 넣기)', d.url)}</details>`).join('\n  ')}
</section>`;
  };
  const mine = posts.filter(p => String(p.x.author || '').includes(BR_MENTOR)), others = posts.filter(p => !String(p.x.author || '').includes(BR_MENTOR));
  const brCss = css + '.kn-q{border:1px solid var(--line);border-radius:6px;padding:10px 14px;margin:10px 0;background:#fcfcfe}.kn-q summary{cursor:pointer;font-weight:700;font-size:14.5px;line-height:1.6}.kn-warn{background:#fff4ec;border:1px solid #f3cdb2;border-radius:8px;padding:12px 16px;margin:14px 0;font-size:14px;color:#6b3a14;line-height:1.7}.kn-sec{font-size:16px;margin:26px 0 4px}.kn-sec small{font-weight:600;color:#5f6675;margin-left:6px;font-size:13px}';
  const brTitle = `브런치 초안 | ${NAME}`, brDesc = '박가영 멘토 브런치에 올릴 글의 뼈대입니다.';
  write('brunch-posts/index.html', `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${brTitle}</title><meta name="description" content="${esc(brDesc)}">
${headTags({ title: brTitle, desc: brDesc, path: '/brunch-posts/', index: false })}
${FONT}
<link rel="stylesheet" href="${R}assets/hub.css">
${FOOTER_CSS(R)}
<style>${brCss}</style>
</head><body>
${HEADER(R, '', '', 'consult/?from=header')}
<section class="hero"><div class="wrap kn-wrap"><div class="crumb"><a href="${R}">홈</a> › 브런치 초안</div><h1>브런치 초안</h1><p>칼럼 속 질문 하나를 골라 쓰는 글의 뼈대예요. 질문을 눌러 펼치고 복사해 가세요.</p></div></section>
<main class="wrap kn-wrap">
<div class="kn-how"><h2>올리는 방법</h2>
<ol><li>아래에서 칼럼을 고르고, 쓰고 싶은 <b>질문 한 개</b>를 눌러 펼칩니다. 칼럼 하나에서 질문마다 서로 다른 글을 쓸 수 있어요.</li><li>브런치 글쓰기에서 제목, 부제, 본문을 붙여 넣고 커버 이미지를 넣습니다.</li><li><b>본문의 괄호 안내 문장은 반드시 박가영 멘토가 직접 쓴 경험으로 바꾸거나 지웁니다.</b> 초안은 뼈대일 뿐이라, 멘토의 이야기가 들어가야 칼럼 요약과 다른 글이 됩니다.</li><li>본문 아래에 링크를 따로 붙여 넣고 Enter를 눌러 링크 카드로 만듭니다.</li></ol>
<p>칼럼 내용을 그대로 옮기지 마세요. 같은 글이 두 곳에 있으면 어느 쪽이 원본인지 흐려집니다. 이 페이지는 검색에 노출되지 않고, 칼럼을 발행하면 자동으로 갱신돼요.</p></div>
<h2 class="kn-sec">박가영 멘토가 쓴 칼럼 <small>${mine.length}편</small></h2>
${mine.length ? mine.map(brCard).join('\n') : '<div class="kn-empty">박가영 멘토 작성 칼럼이 아직 없어요.</div>'}
<h2 class="kn-sec">다른 멘토·편집팀의 칼럼 <small>${others.length}편</small></h2>
<div class="kn-warn">이 칼럼들은 작성자가 박가영 멘토가 아닙니다. 브런치는 박가영 멘토 개인 계정이므로, 해당 내용을 박가영 멘토가 직접 확인하고 자기 경험으로 다시 쓸 수 있을 때만 사용하세요. 다른 사람이 쓴 글을 그대로 올리면 작성자 표기가 사실과 달라집니다.</div>
${others.map(brCard).join('\n')}
</main>
${siteFooter(R)}
<script>${KN_JS}</script>
</body></html>`);
}

// 4) 옛 주소 → 새 주소 연결 페이지 ----------------------------------------
const redirect = (file, to) => write(file, `<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><title>${NAME}</title>
<meta name="robots" content="noindex"><link rel="canonical" href="${SITE}/${to}">
<meta http-equiv="refresh" content="0; url=${to}">
<script>location.replace('${to}'+location.search+location.hash);</script>
</head><body><a href="${to}">${NAME}로 이동</a></body></html>
`);
redirect('main-page-mockup.html', './');
redirect('certs-main.html', 'certs/');
redirect('cert-detail-mockup.html', 'certs/industrial-safety-engineer/');

// 5) sitemap.xml · robots.txt (검색 노출 대상만) ---------------------------
const urls = ['/', '/certs/', ...(cfg.site.eligibilityReady ? ['/eligibility/'] : []), ...(cfg.site.appointReady ? ['/appointment/'] : []), '/schedule/', ...(cfg.site.jobsReady ? ['/jobs/'] : []), '/columns/', ...COLUMNS.map(x => `/columns/${x.slug}/`), '/notices/', ...NOTICES.map(x => `/notices/${x.slug}/`), ...(REVIEWS.length ? ['/reviews/', ...REVIEWS.map(x => `/reviews/${x.slug}/`)] : []), '/managers/', '/data-policy/', '/privacy/',...cfg.certs.filter(isReady).map(c => `/certs/${c.slug}/`)];
// 실제 수정일: 글은 작성일·수정일, 그 밖의 페이지는 통계 조회일(사이트 데이터 기준일)
const dayOf = v => { const d = new Date(v); return isNaN(d) ? null : d.toISOString().slice(0, 10); };
const latest = (...xs) => xs.filter(Boolean).sort().pop() || asOf;
const lastmodOf = u => {
  let m;
  if ((m = u.match(/^\/columns\/([^/]+)\/$/))) { const x = COLUMNS.find(c => c.slug === m[1]); if (x) return latest(x.date, dayOf(x.updated)); }
  if ((m = u.match(/^\/notices\/([^/]+)\/$/))) { const x = NOTICES.find(c => c.slug === m[1]); if (x) return x.date; }
  if ((m = u.match(/^\/reviews\/([^/]+)\/$/))) { const x = REVIEWS.find(c => c.slug === m[1]); if (x) return x.date; }
  if (u === '/columns/') return latest(...COLUMNS.map(c => latest(c.date, dayOf(c.updated))));
  if (u === '/notices/') return latest(...NOTICES.map(c => c.date));
  if (u === '/reviews/') return latest(...REVIEWS.map(c => c.date));
  return asOf;
};
// 4-1) RSS 피드 (rss.xml): 칼럼 + 공지사항 최신 30개. 네이버 서치어드바이저·다음 등에 제출하면 새 글을 빨리 수집해요.
// 예약 발행 글은 공개 시간이 지나야 들어갑니다(COLUMNS·NOTICES 가 이미 걸러 둠).
{
  const rfc822 = iso => new Date(iso).toUTCString().replace('GMT', '+0000');
  const cdata = h => `<![CDATA[${String(h).replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
  const abs = h => h.replace(/(href|src)="\/(?!\/)/g, `$1="${SITE}/`);
  const strip = md => String(md || '').replace(/<[^>]+>|!\[[^\]]*\]\([^)]*\)|[#>*_`|]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
  const items = [
    ...COLUMNS.map(x => ({ x, path: `/columns/${x.slug}/`, cats: [...x.certs.map(s => certBySlug(s)?.name).filter(Boolean), ...(x.category || [])], kind: '자격 칼럼', author: x.author || '자격 인사이트 편집팀' })),
    ...NOTICES.map(x => ({ x, path: `/notices/${x.slug}/`, cats: [x.category], kind: '공지사항', author: NAME })),
  ].sort((a, b) => b.x.published.localeCompare(a.x.published)).slice(0, 30);
  const last = items[0] ? rfc822(items[0].x.published) : new Date().toUTCString();
  fs.writeFileSync('rss.xml', `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
  <title>${esc(NAME)} (certinsight)</title>
  <link>${SITE}/</link>
  <atom:link href="${SITE}/rss.xml" rel="self" type="application/rss+xml"/>
  <description>${esc(cfg.site.definition || '')}</description>
  <language>ko</language>
  <lastBuildDate>${last}</lastBuildDate>
${items.map(({ x, path, cats, kind, author }) => `  <item>
    <title>${esc(x.title)}</title>
    <link>${SITE}${encodeURI(path)}</link>
    <guid isPermaLink="true">${SITE}${encodeURI(path)}</guid>
    <pubDate>${rfc822(x.published)}</pubDate>
    <dc:creator>${esc(author)}</dc:creator>
    <category>${esc(kind)}</category>
${[...new Set(cats)].map(c => `    <category>${esc(c)}</category>`).join('\n')}
    <description>${esc(x.description || strip(x.body).slice(0, 160))}</description>
    <content:encoded>${cdata(abs(marked.parse(x.body)))}</content:encoded>
  </item>`).join('\n')}
</channel>
</rss>
`);
}

fs.writeFileSync('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${SITE}${encodeURI(u)}</loc><lastmod>${lastmodOf(u)}</lastmod></url>`).join('\n')}
</urlset>
`);
// llms.txt: AI 가 사이트를 빠르게 파악하도록 정의·핵심 페이지를 정리합니다 (사이트에 이미 공개된 내용만).
{
  const L = [];
  L.push(`# ${NAME}`, '', `> ${cfg.site.definition}`, '');
  L.push(`브랜드 표기: 한글 "${NAME}", 영문 "${cfg.site.nameEn}". 운영: ${BIZ.name}.`, '');
  L.push('## 핵심 페이지');
  L.push(`- [홈 · 무료 응시자격 확인 상담](${SITE}/): 성적증명서로 응시자격까지 부족한 학점을 확인하는 무료 상담`);
  L.push(`- [자격증 분야별 안내](${SITE}/certs/): 종목별 시험 과목·합격 기준·합격률`);
  if (cfg.site.eligibilityReady) L.push(`- [기사·산업기사 응시자격](${SITE}/eligibility/): 학력별 응시자격 정리와 자가진단`);
  L.push(`- [시험 일정](${SITE}/schedule/)`);
  if (cfg.site.jobsReady) L.push(`- [취업·연봉](${SITE}/jobs/)`);
  L.push(`- [담당 멘토](${SITE}/managers/): ${MANAGERS.map(m => `${m.name}(${m.years}년 차)`).join(', ')}`);
  if (REVIEWS.length) L.push(`- [학습자 후기](${SITE}/reviews/): 동의받은 후기만 게재`);
  L.push(`- [칼럼](${SITE}/columns/): 응시자격·시험 준비·취업 이야기`);
  L.push(`- [데이터 정책](${SITE}/data-policy/): 통계 출처와 기준일`, '');
  const rd = cfg.certs.filter(isReady);
  if (rd.length) { L.push('## 자격 종목 상세'); rd.forEach(c => L.push(`- [${c.name}](${SITE}/certs/${c.slug}/)`)); L.push(''); }
  if (COLUMNS.length) { L.push('## 최근 칼럼'); COLUMNS.slice(0, 10).forEach(x => L.push(`- [${x.title}](${SITE}/columns/${x.slug}/)`)); L.push(''); }
  L.push('## 참고', `- 합격률 등 통계는 한국산업인력공단 국가기술자격 통계(공공데이터포털) 기준이며 기준일은 ${asOf}입니다.`, `- 상담 신청: ${SITE}/consult/`, '');
  fs.writeFileSync('llms.txt', L.join('\n'));
}
fs.writeFileSync('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
// IndexNow 소유 확인 파일: 주소가 곧 키 이름이고 내용도 키입니다 (공개되어도 되는 값). tools/indexnow.mjs 가 이 키로 새 글을 알립니다.
if (/^[a-f0-9]{16,128}$/.test(cfg.site.indexNowKey || '')) fs.writeFileSync(`${cfg.site.indexNowKey}.txt`, cfg.site.indexNowKey);

const noidx = cfg.certs.filter(c => !isReady(c)).length;
console.log(`완료${RELEASE ? ' (release)' : ''}: 메인 1 · 허브 1 · 종목 ${cfg.certs.length}개 (검색 노출 ${cfg.certs.length - noidx}, 본문 작성 전 noindex ${noidx}) · sitemap ${urls.length}개 URL`);
