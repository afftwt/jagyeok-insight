// 자격 인사이트 관리자 화면 (/admin)
// - 로그인: vault.json(비밀번호로 잠근 GitHub 토큰)을 브라우저에서 풀어 이 탭(sessionStorage)에만 둬요.
// - 글 목록·읽기: GitHub GraphQL 한 번에 폴더 전체를 읽어요. 저장·삭제·이미지 올리기: GitHub Contents API.
// - 칸 구성: schema.json (build.mjs 가 Pages CMS 설정과 같은 내용으로 만듦). 칼럼은 저장 전에 빌드와 같은 규칙으로 검사해요.
import { marked } from './vendor/marked.esm.js';
import * as YAML from './vendor/yaml/index.js';
import { checkColumn, BLOCKS } from './vendor/column-check.js';

const API = 'https://api.github.com';
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
let S;            // schema.json
let TOKEN = sessionStorage.getItem('ad_tok') || '';
const cache = {}; // name → { entries, at }
let dirty = false;

// ---------- 공통 ----------
function toast(msg, bad = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(t._h); t._h = setTimeout(() => t.className = 'toast', bad ? 6000 : 3200);
}
const kstNow = () => new Date(Date.now() + 9 * 3600e3);
const today = () => kstNow().toISOString().slice(0, 10);
const day = v => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : '');
const pubAt = d => Date.parse(`${day(d.date)}T${/^\d{2}:\d{2}$/.test(d.time || '') ? d.time : '00:00'}:00+09:00`);
const certName = slug => (S.certs.find(c => c.slug === slug) || {}).name || slug;
const optVals = f => (f.options?.values || []).map(v => typeof v === 'object' ? v : { value: v, label: v });
const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const ub64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const encPath = p => p.split('/').map(encodeURIComponent).join('/');
const col = name => S.collections.find(c => c.name === name);

async function gh(path, opt = {}) {
  const r = await fetch(API + path, { ...opt, headers: { Authorization: 'Bearer ' + TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opt.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (r.status === 401) { logout('로그인 정보가 만료됐어요. 토큰이 만료됐거나 취소됐다면 비밀번호를 다시 설정해 주세요.'); throw new Error('401'); }
  const j = r.status === 204 ? null : await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((j && j.message) || 'HTTP ' + r.status); e.status = r.status; throw e; }
  if (j && j.errors && j.errors.length) throw new Error(j.errors[0].message);
  return j;
}

// ---------- 로그인 ----------
async function unlock(pw) {
  const r = await fetch('vault.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('아직 관리자 비밀번호가 설정되지 않았어요. 컴퓨터에서 node tools/admin-password.mjs 를 실행해 주세요.');
  const v = await r.json();
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: ub64(v.salt), iterations: v.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(v.iv) }, key, ub64(v.ct)));
  } catch { throw new Error('비밀번호가 맞지 않아요.'); }
}
function logout(msg) {
  TOKEN = ''; sessionStorage.removeItem('ad_tok'); dirty = false;
  $('#app').hidden = true; $('#login').hidden = false; $('#pw').value = '';
  $('#login-err').textContent = msg || ''; $('#pw').focus();
}
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('#login-btn'); btn.disabled = true; btn.textContent = '확인 중…'; $('#login-err').textContent = '';
  try {
    TOKEN = await unlock($('#pw').value);
    sessionStorage.setItem('ad_tok', TOKEN);
    $('#pw').value = '';
    start();
  } catch (err) { $('#login-err').textContent = err.message; }
  btn.disabled = false; btn.textContent = '로그인';
});
$('#logout').addEventListener('click', () => { if (!dirty || confirm('저장하지 않은 내용이 있어요. 로그아웃할까요?')) logout('로그아웃했어요.'); });
$('#menu-btn').addEventListener('click', () => $('#side').classList.toggle('open'));
window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

// ---------- 데이터 ----------
function parseEntry(c, name, oid, text) {
  const raw = String(text || '').replace(/\r\n/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  let data = {}; try { data = (m && YAML.parse(m[1])) || {}; } catch { data = { title: '(프런트매터 오류) ' + name }; }
  return { name, path: `${c.path}/${name}`, sha: oid, raw, data, body: m ? m[2].replace(/^\n+/, '') : raw };
}
async function load(name, force = false) {
  if (cache[name] && !force) return cache[name].entries;
  const c = col(name), [o, n] = S.repo.split('/');
  const q = 'query($o:String!,$n:String!,$e:String!){repository(owner:$o,name:$n){object(expression:$e){... on Tree{entries{name type oid object{... on Blob{text}}}}}}}';
  const r = await gh('/graphql', { method: 'POST', body: JSON.stringify({ query: q, variables: { o, n, e: `${S.branch}:${c.path}` } }) });
  const ents = (r.data.repository.object?.entries || []).filter(e => e.type === 'blob' && e.name.endsWith('.md')).map(e => parseEntry(c, e.name, e.oid, e.object?.text));
  ents.sort((a, b) => (pubAt(b.data) - pubAt(a.data)) || b.name.localeCompare(a.name));
  cache[name] = { entries: ents, at: Date.now() };
  renderNav();
  return ents;
}
function status(c, d) {
  if (d.draft === true) return { k: 'off', t: '비노출' };
  if (c.name === 'reviews' && d.consent !== true) return { k: 'warn', t: '동의 없음' };
  if (pubAt(d) > Date.now()) return { k: 'sched', t: '예약' };
  return { k: 'on', t: '노출' };
}
function liveUrl(c, e) {
  const d = e.data;
  if (c.name === 'columns') return `/columns/${d.slug}/`;
  if (c.name === 'notices') return `/notices/${String(d.slug || e.name.replace(/\.md$/, '')).trim().toLowerCase().replace(/[^a-z0-9가-힣-]+/g, '-').replace(/^-+|-+$/g, '')}/`;
  return '/reviews/';
}
function toFile(c, data, body, orig = {}) {
  const out = {};
  for (const f of c.fields) {
    if (f.name === 'body') continue;
    const v = data[f.name];
    if (v === undefined || v === null || v === '') continue;
    out[f.name] = v;
  }
  for (const k of Object.keys(orig)) if (!(k in out) && !c.fields.some(f => f.name === k)) out[k] = orig[k]; // 화면에 없는 칸은 그대로 둬요
  // 기존 파일과 같은 모양으로: 시간은 '12:00'처럼 따옴표(다른 YAML 도구가 숫자로 읽지 않게), 긴 줄은 80자에서 접기
  const doc = new YAML.Document(out);
  YAML.visit(doc, { Scalar(_, node) { if (typeof node.value === 'string' && /^\d{1,2}:\d{2}$/.test(node.value)) node.type = 'QUOTE_SINGLE'; } });
  return `---\n${doc.toString()}---\n${String(body || '').replace(/\r\n/g, '\n').trim()}\n`;
}
async function putFile(path, contentB64, sha, message) {
  return gh(`/repos/${S.repo}/contents/${encPath(path)}`, { method: 'PUT', body: JSON.stringify({ message, content: contentB64, branch: S.branch, ...(sha ? { sha } : {}) }) });
}

// ---------- 화면: 사이드 메뉴 ----------
const ICON = { columns: '📝', notices: '📣', reviews: '⭐' };
function renderNav() {
  const cur = location.hash.split('/')[1];
  $('#side-nav').innerHTML = '<div class="side-sec">게시판</div>' + S.collections.map(c =>
    `<a class="side-link${cur === c.name ? ' on' : ''}" href="#/${c.name}"><span class="ico">${ICON[c.name] || '•'}</span>${esc(c.label)}${cache[c.name] ? `<span class="cnt">${cache[c.name].entries.length}</span>` : ''}</a>`).join('');
}

// ---------- 화면: 목록 ----------
const LIST = {
  columns: { subLabel: '자격증', sub: d => [].concat(d.certs || []).map(certName).join(', ') || [].concat(d.category || []).join(', ') || '-', whoLabel: '작성자', who: d => d.author || '-', filter: 'author' },
  notices: { subLabel: '분류', sub: d => d.category || '공지', whoLabel: '상단 고정', who: d => d.pinned ? '고정' : '-', filter: 'category' },
  reviews: { subLabel: '목표 자격', sub: d => d.cert ? certName(d.cert) : '-', whoLabel: '표시 이름', who: d => d.name || '-', filter: 'cert' },
};
let listState = {};
async function showList(name) {
  const c = col(name); if (!c) return go(`#/${S.collections[0].name}`);
  const L = LIST[name] || LIST.columns;
  $('#top-title').textContent = '게시판 관리';
  view.innerHTML = '<div class="card"><div class="loading">불러오는 중…</div></div>';
  let ents;
  try { ents = await load(name, listState.reload); } catch (e) { if (e.message !== '401') view.innerHTML = `<div class="card"><div class="empty">목록을 불러오지 못했어요: ${esc(e.message)}</div></div>`; return; }
  listState.reload = false;
  const st = listState[name] ||= { q: '', f: '', s: '' };
  const ff = c.fields.find(f => f.name === L.filter);
  const fopts = ff ? optVals(ff) : [];
  view.innerHTML = `<div class="card">
    <div class="list-head"><div><h2>${esc(c.label)}</h2><p class="muted" id="total"></p></div>
      <div class="list-actions"><button class="btn" id="reload" type="button">⟳ 새로고침</button>${name === 'columns' ? '<a class="btn" href="https://github.com/afftwt/jagyeok-insight/blob/main/tools/column-prompt.md" target="_blank" rel="noopener">▢ 작성 가이드</a>' : ''}<a class="btn primary" href="#/${name}/new">+ 새 글</a></div></div>
    <div class="filters">
      <select id="f-s"><option value="">상태 전체</option><option value="on">노출</option><option value="sched">예약</option><option value="off">비노출</option>${name === 'reviews' ? '<option value="warn">동의 없음</option>' : ''}</select>
      ${ff ? `<select id="f-f"><option value="">${esc(ff.label)} 전체</option>${fopts.map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('')}</select>` : ''}
      <input id="f-q" type="search" placeholder="제목/내용 검색" value="${esc(st.q)}">
    </div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th class="no">NO</th><th>제목</th><th class="c hide-m">${L.subLabel}</th><th class="c hide-m">${L.whoLabel}</th><th class="c">상태</th><th class="c hide-m">발행일</th><th class="act">관리</th></tr></thead><tbody id="rows"></tbody></table></div>
  </div>`;
  $('#f-s').value = st.s; if ($('#f-f')) $('#f-f').value = st.f;
  const draw = () => {
    const q = st.q.trim().toLowerCase();
    const rows = ents.filter(e => {
      const d = e.data, s = status(c, d);
      if (st.s && s.k !== st.s) return false;
      if (st.f && ![].concat(d[L.filter] ?? []).map(String).includes(st.f)) return false;
      if (q && !(String(d.title || '') + '\n' + e.body).toLowerCase().includes(q)) return false;
      return true;
    });
    $('#total').textContent = `총 ${ents.length}건${rows.length !== ents.length ? ` · 검색 결과 ${rows.length}건` : ''}`;
    $('#rows').innerHTML = rows.length ? rows.map((e, i) => {
      const d = e.data, s = status(c, d);
      return `<tr data-name="${esc(e.name)}">
        <td class="no">${rows.length - i}</td>
        <td class="ttl"><a href="#/${name}/edit/${encodeURIComponent(e.name)}">${esc(d.title || '(제목 없음)')}</a>${d.pinned ? ' <span class="badge sched">고정</span>' : ''}<small>${esc(e.name)}</small></td>
        <td class="c sub hide-m">${esc(L.sub(d))}</td>
        <td class="c hide-m">${esc(L.who(d))}</td>
        <td class="c"><span class="badge ${s.k}">${s.t}</span></td>
        <td class="c hide-m">${esc(day(d.date))}${d.time ? `<br><small class="muted">${esc(d.time)}</small>` : ''}</td>
        <td class="act"><a class="btn sm" href="${S.site}${liveUrl(c, e)}" target="_blank" rel="noopener">URL</a><a class="btn sm" href="#/${name}/edit/${encodeURIComponent(e.name)}">수정</a><button class="btn sm" data-act="toggle" type="button">${d.draft === true ? '노출' : '비노출'}</button><button class="btn sm danger" data-act="del" type="button">삭제</button></td>
      </tr>`;
    }).join('') : '<tr><td colspan="7" class="empty">글이 없어요.</td></tr>';
  };
  draw();
  $('#f-q').addEventListener('input', e => { st.q = e.target.value; draw(); });
  $('#f-s').addEventListener('change', e => { st.s = e.target.value; draw(); });
  $('#f-f')?.addEventListener('change', e => { st.f = e.target.value; draw(); });
  $('#reload').addEventListener('click', () => { listState.reload = true; showList(name); });
  $('#rows').addEventListener('click', async ev => {
    const b = ev.target.closest('button[data-act]'); if (!b) return;
    const e = ents.find(x => x.name === b.closest('tr').dataset.name); if (!e) return;
    if (b.dataset.act === 'del') {
      if (!confirm(`"${e.data.title}" 글을 삭제할까요?\n삭제하면 사이트에서도 사라져요. (GitHub 기록에는 남아 있어 복구할 수 있어요)`)) return;
      b.disabled = true;
      try {
        await gh(`/repos/${S.repo}/contents/${encPath(e.path)}`, { method: 'DELETE', body: JSON.stringify({ message: `Delete ${e.path} (via /admin)`, sha: e.sha, branch: S.branch }) });
        ents.splice(ents.indexOf(e), 1); renderNav(); draw(); toast('삭제했어요. 1~3분 뒤 사이트에서 사라져요.');
      } catch (err) { b.disabled = false; if (err.message !== '401') toast('삭제하지 못했어요: ' + err.message, true); }
    } else {
      const to = e.data.draft !== true;
      const data = { ...e.data, draft: to };
      if (c.name === 'columns' && !to) {
        const chk = checkColumn(toFile(c, data, e.body, e.data), new Set(S.certs.map(x => x.slug)), YAML);
        const fatal = chk.issues.filter(i => i.fatal);
        if (fatal.length) { toast(`노출하기 전에 고칠 점이 ${fatal.length}개 있어요. 수정 화면에서 확인해 주세요.`, true); return; }
      }
      b.disabled = true;
      try {
        const raw = toFile(c, data, e.body, e.data);
        const r = await putFile(e.path, b64(new TextEncoder().encode(raw)), e.sha, `Update ${e.path} (via /admin)`);
        Object.assign(e, { sha: r.content.sha, raw, data }); draw();
        toast(to ? '비노출로 바꿨어요.' : '노출로 바꿨어요. 1~3분 뒤 사이트에 반영돼요.');
      } catch (err) { b.disabled = false; if (err.message !== '401') toast('바꾸지 못했어요: ' + err.message, true); }
    }
  });
}

// ---------- 본문 미리보기 (사이트의 칼럼 블록 모양과 같게) ----------
function renderNB(type, head, inner) {
  const blk = t => marked.parse(t), parts = head.split('|').map(t => t.trim());
  if (type === 'answer') return `<aside class="nb nb-answer"><span class="nb-stamp">${esc(head || '결론')}</span><div class="nb-body">${blk(inner)}</div></aside>`;
  if (type === 'facts') return `<div class="nb nb-facts">${inner.split('\n').map(l => l.split('|').map(t => t.trim())).filter(x => x[0] && x[1]).map(x => `<div><b>${esc(x[0])}</b><span>${esc(x[1])}</span>${x[2] ? `<small>${esc(x[2])}</small>` : ''}</div>`).join('')}</div>`;
  if (type === 'define') return `<div class="nb nb-define"><span class="nb-tag">정의</span><p class="nb-title">${esc(head)}</p>${blk(inner)}</div>`;
  if (type === 'steps') return `<div class="nb nb-steps"><p class="nb-title">${esc(parts[0] || '순서')}${parts[1] ? `<em>${esc(parts[1])}</em>` : ''}</p>${blk(inner)}</div>`;
  if (type === 'warn') return `<aside class="nb nb-warn"><span class="nb-tag">${esc(head || '주의')}</span>${blk(inner)}</aside>`;
  if (type === 'case') return `<div class="nb nb-case"><span class="nb-tag">${esc(parts[0] || '사례')}</span>${parts[1] ? `<p class="nb-title">${esc(parts[1])}</p>` : ''}${blk(inner)}</div>`;
  if (type === 'memo') return `<aside class="nb nb-memo"><span class="nb-tag">멘토 메모${head ? ` · ${esc(head)}` : ''}</span>${blk(inner)}</aside>`;
  if (type === 'source') return `<div class="nb nb-source">${blk(inner)}</div>`;
  if (type === 'cta') {
    const slugs = head ? head.split(',').map(t => t.trim()).filter(Boolean) : [];
    const main = slugs.length ? slugs.map(s => `<a class="btn" href="#">${esc(certName(s))} 시험 정보 보기 →</a>`).join('') : '<a class="btn" href="#">응시자격 자가진단 →</a>';
    return `<aside class="nb nb-cta"><div class="nb-cta-text">${blk(inner)}</div><div class="nb-cta-btns">${main}<a class="nb-cta-sub" href="#">무료 상담 신청</a></div></aside>`;
  }
  if (type === 'faq') {
    const qa = inner.split(/^Q\.\s*/m).map(t => t.trim()).filter(Boolean).map(t => { const [q, ...r] = t.split('\n'); return [q.trim(), r.join('\n').replace(/^\s*A\.\s*/, '').trim()]; }).filter(([q, a]) => q && a);
    return `<dl class="nb nb-faq">${qa.map(([q, a]) => `<dt><i>Q</i>${marked.parseInline(q)}</dt><dd><i>A</i><div>${blk(a)}</div></dd>`).join('')}</dl>`;
  }
  return '';
}
function renderBody(body, blocks) {
  if (!blocks) return marked.parse(body || '');
  const parts = [];
  const src = String(body || '').replace(/\r\n/g, '\n').replace(/^:::[ \t]*([a-z]+)[ \t]*([^\n]*)\n([\s\S]*?)\n:::[ \t]*$/gm, (m, type, head, inner) =>
    BLOCKS.has(type) ? `\n@@NB${parts.push(renderNB(type, head.trim(), inner.trim())) - 1}@@\n` : m);
  return marked.parse(src).replace(/<p>@@NB(\d+)@@<\/p>/g, (_, i) => parts[+i]).replace(/<table>/g, '<div class="tbl-wrap"><table>').replace(/<\/table>/g, '</table></div>');
}
const previewDoc = html => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><base href="${location.origin}/" target="_blank">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard-dynamic-subset.min.css">
<link rel="stylesheet" href="assets/hub.css"><link rel="stylesheet" href="assets/columns.css"><link rel="stylesheet" href="assets/column-note.css">
<style>body{background:#fff;margin:0;padding:18px 22px}.art{max-width:none!important}</style></head><body><article class="art note">${html}</article></body></html>`;

// ---------- 화면: 작성·수정 ----------
const SNIP = {
  h2: ['\n## ', '소제목', '\n'], h3: ['\n### ', '작은 소제목', '\n'], b: ['**', '굵게', '**'], link: ['[', '링크 글자', '](https://)'],
  ul: ['\n- ', '항목', '\n'], ol: ['\n1. ', '항목', '\n'],
  table: ['\n| 구분 | 내용 |\n|---|---|\n| ', '항목', ' | 값 |\n\n:::source\n- [출처 기관](https://)\n:::\n'],
  answer: [':::answer 결론\n', '질문에 대한 직답을 2~3문장으로 적어요.', '\n:::\n'],
  facts: ['\n:::facts\n', '항목 | 값 | 설명', '\n:::\n'],
  steps: ['\n:::steps 준비 순서\n1. ', '첫 단계', '\n2. 두 번째 단계\n:::\n'],
  warn: ['\n:::warn 주의\n', '주의할 점을 적어요.', '\n:::\n'],
  memo: ['\n:::memo\n', '멘토 메모를 적어요.', '\n:::\n'],
  cta: ['\n:::cta ', '종목-주소', '\n버튼 위에 보일 안내 문장\n:::\n'],
  faq: ['\n:::faq\nQ. ', '질문', '\nA. 답변\n\nQ. 두 번째 질문\nA. 답변\n:::\n'],
  source: ['\n:::source\n- [', '출처 기관·페이지', '](https://)\n:::\n'],
};
async function showEdit(name, file) {
  const c = col(name); if (!c) return go('#/');
  $('#top-title').textContent = c.label + (file ? ' 수정' : ' 새 글');
  view.innerHTML = '<div class="card"><div class="loading">불러오는 중…</div></div>';
  let ents; try { ents = await load(name); } catch (e) { return; }
  const e = file ? ents.find(x => x.name === file) : null;
  if (file && !e) { view.innerHTML = '<div class="card"><div class="empty">글을 찾을 수 없어요. 목록에서 새로고침해 주세요.</div></div>'; return; }
  const isCol = name === 'columns';
  const data = e ? { ...e.data } : {};
  if (!e) for (const f of c.fields) if (f.default !== undefined) data[f.name] = f.default;
  if (!e) data.date = today();
  if (data.date) data.date = day(data.date);
  let body = e ? e.body : '';
  const origRaw = e ? toFile(c, e.data, e.body, e.data) : null;
  const bodyF = c.fields.find(f => f.name === 'body');
  const blocks = bodyF?.type === 'code';

  const fieldHtml = f => {
    const v = data[f.name], req = f.required ? '<span class="req">*</span>' : '', hint = f.description ? `<p class="hint">${esc(f.description)}</p>` : '';
    const id = 'f-' + f.name;
    if (f.name === 'draft') return `<div class="fld"><label for="${id}">상태</label><select id="${id}" data-f="draft" data-t="draftsel"><option value="0">노출 (사이트에 공개)</option><option value="1">비노출 (임시저장)</option></select><p class="hint">노출로 두고 발행일·시간을 미래로 정하면 그 시각에 자동으로 공개돼요(예약 발행).</p></div>`;
    if (f.type === 'string') return `<div class="fld"><label for="${id}">${esc(f.label)}${req}${['title', 'mentorNote'].includes(f.name) ? `<span class="count" data-count="${f.name}"></span>` : ''}</label><input type="text" id="${id}" data-f="${f.name}" value="${esc(v)}">${hint}</div>`;
    if (f.type === 'text') return `<div class="fld"><label for="${id}">${esc(f.label)}${req}${f.name === 'description' ? `<span class="count" data-count="${f.name}"></span>` : ''}</label><textarea id="${id}" data-f="${f.name}" rows="3">${esc(v)}</textarea>${hint}</div>`;
    if (f.type === 'date') return `<div class="fld"><label for="${id}">${esc(f.label)}${req}</label><input type="date" id="${id}" data-f="${f.name}" value="${esc(day(v))}">${hint}</div>`;
    if (f.type === 'boolean') return `<div class="fld"><label class="toggle"><input type="checkbox" id="${id}" data-f="${f.name}" data-t="bool"${v === true ? ' checked' : ''}>${esc(f.label)}</label>${hint}</div>`;
    if (f.type === 'select' && f.options?.multiple) { const cur = [].concat(v || []).map(String); return `<div class="fld"><span class="lbl">${esc(f.label)}${req}</span><div class="chips" data-f="${f.name}" data-t="multi">${optVals(f).map(o => `<label><input type="checkbox" value="${esc(o.value)}"${cur.includes(String(o.value)) ? ' checked' : ''}>${esc(o.label)}</label>`).join('')}</div>${hint}</div>`; }
    if (f.type === 'select') return `<div class="fld"><label for="${id}">${esc(f.label)}${req}</label><select id="${id}" data-f="${f.name}"><option value="">${f.name === 'time' ? '선택 안 함 (발행일 0시)' : '선택 안 함'}</option>${optVals(f).map(o => `<option value="${esc(o.value)}"${String(v ?? '') === String(o.value) ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>${hint}</div>`;
    if (f.type === 'image') return `<div class="fld"><span class="lbl">${esc(f.label)}${req}</span><div class="img-box" data-f="${f.name}" data-t="image">${v ? `<img src="${esc(v)}" alt="">` : ''}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif"><span class="muted small img-path">${esc(v || '선택된 파일 없음')}</span>${v ? '<button type="button" class="btn sm img-del">이미지 빼기</button>' : ''}</div>${hint}</div>`;
    if (f.type === 'code' || f.type === 'rich-text') return `<div class="fld"><span class="lbl">${esc(f.label)}${req}</span>${hint}
      <div class="editor" id="editor"><div class="ed-tools">
        <button type="button" data-s="h2" title="소제목">제목2</button><button type="button" data-s="h3">제목3</button><button type="button" data-s="b"><b>B</b></button><button type="button" data-s="link">링크</button><button type="button" data-s="ul">• 목록</button><button type="button" data-s="ol">1. 목록</button><button type="button" data-s="table">표</button><button type="button" data-s="img">이미지</button>
        ${blocks ? '<span class="sep"></span><button type="button" class="blk" data-s="answer">직답</button><button type="button" class="blk" data-s="facts">핵심수치</button><button type="button" class="blk" data-s="steps">순서</button><button type="button" class="blk" data-s="warn">주의</button><button type="button" class="blk" data-s="memo">메모</button><button type="button" class="blk" data-s="cta">버튼</button><button type="button" class="blk" data-s="faq">FAQ</button><button type="button" class="blk" data-s="source">출처</button>' : ''}
        <span class="tabs"><button type="button" data-m="both" class="on">나란히</button><button type="button" data-m="write">쓰기</button><button type="button" data-m="preview">미리보기</button></span>
      </div><div class="ed-body"><textarea id="body" spellcheck="false" placeholder="${blocks ? '칼럼 작성 프롬프트로 만든 마크다운을 그대로 붙여 넣으세요.' : '본문을 마크다운으로 적어요. ## 소제목, **굵게**, - 목록'}">${esc(body)}</textarea><iframe id="pv" title="미리보기" sandbox="allow-same-origin allow-popups"></iframe></div></div><input type="file" id="body-img" accept="image/png,image/jpeg,image/webp,image/gif" hidden></div>`;
    return '';
  };
  const fields = c.fields.filter(f => f.name !== 'body');
  const by = n => fields.find(f => f.name === n);
  const used = new Set();
  const take = n => { const f = by(n); if (!f || used.has(n)) return ''; used.add(n); return fieldHtml(f); };
  let html = '';
  for (const f of fields) {
    if (used.has(f.name)) continue;
    if (f.name === 'date' && by('time')) { html += `<div class="row2">${take('date')}${take('time')}</div>`; continue; }
    if (f.name === 'time' && by('date')) continue;
    html += take(f.name);
  }
  if (bodyF) html += fieldHtml(bodyF);

  view.innerHTML = `${isCol ? '<div class="tip">💡 본문은 <b>칼럼 작성 프롬프트로 만든 마크다운</b>을 붙여 넣으면 돼요. 오른쪽 미리보기가 사이트와 같은 모양이고, 저장 전에 사이트 빌드와 <b>같은 규칙으로 자동 검사</b>해요.</div>' : ''}
  <form class="card" id="ef" autocomplete="off"><div class="form">
    <div class="form-head"><h2>${e ? esc(e.data.title || e.name) : '새 글 쓰기'}</h2>${e ? `<a class="btn sm" href="${S.site}${liveUrl(c, e)}" target="_blank" rel="noopener">사이트에서 보기 ↗</a>` : ''}</div>
    ${e ? `<p class="muted small" style="margin:0 0 18px">파일: ${esc(e.path)}</p>` : '<p class="muted small" style="margin:0 0 18px">저장하면 GitHub에 바로 올라가고, 1~3분 뒤 사이트에 반영돼요.</p>'}
    ${html}
    <div id="check"></div>
  </div>
  <div class="save-bar"><span class="muted" id="save-note"></span><a class="btn" href="#/${name}">목록</a>${e ? '<button class="btn danger" type="button" id="del">삭제</button>' : ''}<button class="btn primary" id="save">저장</button></div></form>`;

  const form = $('#ef');
  if ($('[data-t="draftsel"]')) $('[data-t="draftsel"]').value = data.draft === true ? '1' : '0';
  const read = () => {
    form.querySelectorAll('[data-f]').forEach(el => {
      const k = el.dataset.f, t = el.dataset.t;
      if (t === 'draftsel') data.draft = el.value === '1';
      else if (t === 'bool') data[k] = el.checked;
      else if (t === 'multi') data[k] = [...el.querySelectorAll('input:checked')].map(i => i.value);
      else if (t === 'image') { /* 업로드 시 직접 넣어요 */ }
      else data[k] = el.value.trim();
    });
    if ($('#body')) body = $('#body').value;
  };
  const counts = () => form.querySelectorAll('[data-count]').forEach(s => { const n = [...String(data[s.dataset.count] || '')].length; s.textContent = n ? `${n}자` : ''; });
  const rawNow = () => toFile(c, data, body, e ? e.data : {});
  let pvT, ckT;
  const preview = () => { const pv = $('#pv'); if (pv) pv.srcdoc = previewDoc(renderBody(body, blocks)); };
  const check = () => {
    if (!isCol) return { fatal: [], warn: [] };
    const r = checkColumn(rawNow(), new Set(S.certs.map(x => x.slug)), YAML);
    const fatal = r.issues.filter(i => i.fatal), warn = r.issues.filter(i => !i.fatal);
    const box = $('#check');
    if (fatal.length) box.innerHTML = `<div class="check ${data.draft ? 'warn' : 'bad'}"><b>${data.draft ? '공개 전에 고칠 점' : '저장 전에 고칠 점'} ${fatal.length}개${data.draft ? ' (비노출 글이라 지금은 저장할 수 있어요)' : ' — 이대로 공개하면 사이트 빌드가 멈춰요'}</b><ul>${fatal.map(i => `<li>${esc(i.msg)}</li>`).join('')}</ul>${warn.length ? `<details style="margin-top:6px"><summary>권장 사항 ${warn.length}개</summary><ul>${warn.map(i => `<li>${esc(i.msg)}</li>`).join('')}</ul></details>` : ''}</div>`;
    else box.innerHTML = `<div class="check ${warn.length ? 'warn' : 'ok'}"><b>${warn.length ? `검사 통과 · 권장 사항 ${warn.length}개` : '검사 통과 ✓'}</b>${warn.length ? `<ul>${warn.map(i => `<li>${esc(i.msg)}</li>`).join('')}</ul>` : ''}</div>`;
    return { fatal, warn };
  };
  const onChange = () => {
    read(); counts();
    dirty = !e ? !!(data.title || body) : rawNow() !== origRaw;
    $('#save-note').textContent = dirty ? '저장하지 않은 변경 사항이 있어요' : '';
    clearTimeout(pvT); pvT = setTimeout(preview, 250);
    clearTimeout(ckT); ckT = setTimeout(check, 500);
  };
  form.addEventListener('input', onChange);
  form.addEventListener('change', onChange);
  read(); counts(); preview(); if (isCol && (e || body)) check();

  // 편집 도구
  const ta = $('#body');
  const insert = (pre, mid, post) => {
    const s = ta.selectionStart, en = ta.selectionEnd, sel = ta.value.slice(s, en) || mid;
    ta.setRangeText(pre + sel + post, s, en, 'end');
    ta.selectionStart = s + pre.length; ta.selectionEnd = s + pre.length + sel.length; ta.focus(); onChange();
  };
  form.querySelector('.ed-tools')?.addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.m) { const ed = $('#editor'); ed.className = 'editor' + (b.dataset.m === 'both' ? '' : ' mode-' + b.dataset.m); form.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b)); return; }
    if (b.dataset.s === 'img') { $('#body-img').click(); return; }
    const sn = SNIP[b.dataset.s]; if (sn) insert(...sn);
  });
  ta?.addEventListener('keydown', ev => { if (ev.key === 'Tab') { ev.preventDefault(); insert('  ', '', ''); } });

  // 이미지 올리기
  const upload = async file => {
    if (file.size > 5 * 1024 * 1024) { toast('이미지는 5MB 이하로 올려 주세요.', true); return null; }
    const ext = (file.name.match(/\.(png|jpe?g|webp|gif)$/i) || [, 'png'])[1].toLowerCase();
    const p = `${S.media.input}/${today().replace(/-/g, '')}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    toast('이미지 올리는 중…');
    await putFile(p, b64(new Uint8Array(await file.arrayBuffer())), null, `Upload ${p} (via /admin)`);
    toast('이미지를 올렸어요. 사이트에는 1~3분 뒤 보여요.');
    return p.replace(S.media.input, S.media.output);
  };
  form.querySelectorAll('[data-t="image"]').forEach(box => {
    const k = box.dataset.f;
    box.addEventListener('change', async ev => {
      const file = ev.target.files?.[0]; if (!file) return;
      try { const url = await upload(file); if (!url) return; data[k] = url; box.querySelector('img')?.remove(); box.insertAdjacentHTML('afterbegin', `<img src="${URL.createObjectURL(file)}" alt="">`); box.querySelector('.img-path').textContent = url; onChange(); }
      catch (err) { if (err.message !== '401') toast('이미지를 올리지 못했어요: ' + err.message, true); }
    });
    box.addEventListener('click', ev => { if (ev.target.closest('.img-del')) { data[k] = ''; box.querySelector('img')?.remove(); box.querySelector('.img-path').textContent = '선택된 파일 없음'; ev.target.remove(); onChange(); } });
  });
  $('#body-img')?.addEventListener('change', async ev => {
    const file = ev.target.files?.[0]; ev.target.value = ''; if (!file) return;
    try { const url = await upload(file); if (url) insert('\n![', '이미지 설명', `](${url})\n`); }
    catch (err) { if (err.message !== '401') toast('이미지를 올리지 못했어요: ' + err.message, true); }
  });

  // 저장
  form.addEventListener('submit', async ev => {
    ev.preventDefault(); read();
    form.querySelectorAll('.fld.bad').forEach(x => { x.classList.remove('bad'); x.querySelector('.ferr')?.remove(); });
    const bad = [];
    for (const f of c.fields) {
      const v = f.name === 'body' ? body : data[f.name];
      const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
      let msg = '';
      if (f.required && empty) msg = `${f.label}을(를) 입력해 주세요`;
      else if (f.pattern && !empty && !new RegExp(f.pattern.regex).test(String(v))) msg = f.pattern.message;
      if (msg) {
        bad.push(msg);
        const el = f.name === 'body' ? $('#editor')?.closest('.fld') : form.querySelector(`[data-f="${f.name}"]`)?.closest('.fld');
        if (el) { el.classList.add('bad'); el.insertAdjacentHTML('beforeend', `<p class="ferr">${esc(msg)}</p>`); }
      }
    }
    if (isCol && data.slug && ents.some(x => x !== e && x.data.slug === data.slug)) bad.push('같은 주소(영문)를 쓰는 칼럼이 이미 있어요. 다른 주소로 바꿔 주세요.');
    if (bad.length) { toast(bad[0], true); form.querySelector('.fld.bad')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    const { fatal } = check();
    if (isCol && fatal.length && !data.draft) { toast(`공개하기 전에 고칠 점이 ${fatal.length}개 있어요. 아래 목록을 확인해 주세요. (비노출로 두면 저장할 수 있어요)`, true); $('#check').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }

    let path = e ? e.path : null;
    if (!path) {
      const [y, m, d] = day(data.date || today()).split('-'), t = kstNow().toISOString();
      const base = c.filename.replace('{year}', y).replace('{month}', m).replace('{day}', d).replace('{hour}', t.slice(11, 13)).replace('{minute}', t.slice(14, 16)).replace('{second}', t.slice(17, 19)).replace('{fields.slug}', data.slug || 'post').replace(/\.md$/, '');
      let name = base + '.md', i = 2;
      while (ents.some(x => x.name === name)) { if (isCol) { toast('같은 날짜·주소의 파일이 이미 있어요. 주소(영문)를 바꿔 주세요.', true); return; } name = `${base}-${i++}.md`; }
      path = `${c.path}/${name}`;
    }
    const raw = rawNow();
    const btn = $('#save'); btn.disabled = true; btn.textContent = '저장 중…';
    try {
      const r = await putFile(path, b64(new TextEncoder().encode(raw)), e?.sha, `${e ? 'Update' : 'Create'} ${path} (via /admin)`);
      const entry = parseEntry(c, path.split('/').pop(), r.content.sha, raw);
      if (e) Object.assign(e, entry); else ents.unshift(entry);
      dirty = false;
      const s = status(c, entry.data);
      toast(s.k === 'sched' ? `저장했어요. ${day(entry.data.date)} ${entry.data.time || '00:00'}에 자동으로 공개돼요.` : s.k === 'on' ? '저장했어요. 1~3분 뒤 사이트에 반영돼요.' : '저장했어요. (비노출 상태예요)');
      go(`#/${name}`);
    } catch (err) {
      btn.disabled = false; btn.textContent = '저장';
      if (err.message === '401') return;
      toast(err.status === 409 ? '다른 곳(Pages CMS 등)에서 먼저 고친 글이에요. 목록에서 새로고침한 뒤 다시 고쳐 주세요.' : '저장하지 못했어요: ' + err.message, true);
    }
  });
  $('#del')?.addEventListener('click', async () => {
    if (!confirm(`"${e.data.title}" 글을 삭제할까요?\n삭제하면 사이트에서도 사라져요. (GitHub 기록에는 남아 있어 복구할 수 있어요)`)) return;
    try {
      await gh(`/repos/${S.repo}/contents/${encPath(e.path)}`, { method: 'DELETE', body: JSON.stringify({ message: `Delete ${e.path} (via /admin)`, sha: e.sha, branch: S.branch }) });
      ents.splice(ents.indexOf(e), 1); dirty = false; toast('삭제했어요.'); go(`#/${name}`);
    } catch (err) { if (err.message !== '401') toast('삭제하지 못했어요: ' + err.message, true); }
  });
}

// ---------- 라우팅 ----------
let lastHash = location.hash;
function go(h) { if (location.hash === h) route(); else location.hash = h; }
function route() {
  if (!TOKEN) return;
  $('#side').classList.remove('open');
  const [, name, act, file] = location.hash.split('/');
  renderNav();
  if (!name) return go(`#/${S.collections[0].name}`);
  if (act === 'new') showEdit(name, null);
  else if (act === 'edit' && file) showEdit(name, decodeURIComponent(file));
  else showList(name);
  lastHash = location.hash;
}
window.addEventListener('hashchange', () => {
  if (dirty && !confirm('저장하지 않은 내용이 있어요. 이 화면을 떠날까요?')) { history.replaceState(null, '', lastHash); return; }
  dirty = false; route();
});

async function start() {
  $('#login').hidden = true; $('#app').hidden = false;
  $('#site-link').href = S.site + '/';
  $('#top-note').textContent = '저장하면 1~3분 뒤 사이트에 반영돼요';
  route();
}

(async () => {
  S = await (await fetch('schema.json', { cache: 'no-store' })).json();
  if (TOKEN) start(); else logout();
})();
