// 상담 신청 랜딩: 폼 전송 (구글 Apps Script 웹 앱으로)
if (new URLSearchParams(location.search).has('memo')) document.body.classList.add('show-memo');

const form = document.getElementById('cf');
const ENDPOINT = form.dataset.endpoint;

// ?cert=자격명 으로 들어오면 관심 자격 미리 선택
const want = new URLSearchParams(location.search).get('cert');
if (want) {
  const sel = form.cert;
  if (![...sel.options].some(o => o.value === want)) sel.add(new Option(want, want), 0);
  sel.value = want;
}

// ?manager=이름 으로 들어오면 담당 멘토 표시 (신청 페이지 주소에도 남아 시트에서 확인 가능)
const mgr = new URLSearchParams(location.search).get('manager');
const mgrBox = document.getElementById('cf-manager');
if (mgr && mgrBox) {
  const photo = { '노희진': 'noh-heejin', '박가영': 'park-gayoung', '조재희': 'cho-jaehee', '윤진섭': 'yoon-jinseop' }[mgr];
  mgrBox.innerHTML = `${photo ? `<img src="../assets/managers/${photo}-160.webp" alt="" width="32" height="32" style="border-radius:50%;object-fit:cover">` : ''}<span><b></b> 멘토에게 상담을 신청해요</span>`;
  mgrBox.querySelector('b').textContent = mgr;
  mgrBox.hidden = false; mgrBox.style.display = 'flex';
}

// 신청 경로: 시행일(개인정보처리방침) 이후에는 클릭한 페이지·유입 사이트·최초 방문 페이지를 신청 페이지 주소 뒤에 붙여 보냅니다.
const TRACK_START = Date.parse((form.dataset.trackStart || '') + 'T00:00:00+09:00');
function pageInfo() {
  if (!TRACK_START || Date.now() < TRACK_START) return location.href;
  let base = location.pathname + location.search;
  try { base = decodeURIComponent(base); } catch (_) {}
  let ref = '';
  try { const u = new URL(document.referrer); if (u.hostname === location.hostname && !u.pathname.startsWith('/consult/')) ref = u.pathname; } catch (_) {}
  let en = {};
  try { en = JSON.parse(sessionStorage.getItem('ci_entry') || '{}'); } catch (_) {}
  const add = [];
  if (ref) add.push('ref=' + ref.slice(0, 70));
  if (en.s) add.push('src=' + en.s);
  if (en.p && en.p !== ref) add.push('entry=' + en.p.slice(0, 70));
  return add.length ? base + (base.includes('?') ? '&' : '?') + add.join('&') : base;
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const err = form.querySelector('.qerr'), btn = form.querySelector('button[type=submit]');
  const fd = new FormData(form);
  const digits = String(fd.get('phone') || '').replace(/[^0-9]/g, '');
  const fail = m => { err.textContent = m; err.hidden = false; btn.disabled = false; btn.textContent = '무료로 확인받기'; };
  if (digits.length < 9 || digits.length > 11) return fail('연락처를 정확히 입력해 주세요.');
  if (fd.get('agree') !== 'Y') return fail('개인정보 수집·이용에 동의해 주세요.');
  err.hidden = true; btn.disabled = true; btn.textContent = '전송 중…';
  fd.set('page', pageInfo());
  if (!ENDPOINT) return fail('상담 신청 접수를 준비 중입니다. 잠시 후 다시 시도해 주세요.');
  try {
    const r = await fetch(ENDPOINT, { method: 'POST', body: new URLSearchParams(fd) });
    const j = await r.json().catch(() => ({ ok: r.ok }));
    if (!j.ok) return fail(j.error === 'phone' ? '연락처를 정확히 입력해 주세요.' : '전송에 실패했어요. 잠시 후 다시 시도해 주세요.');
  } catch (_) { return fail('전송에 실패했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.'); }
  form.hidden = true;
  document.getElementById('cf-done').hidden = false;
  document.getElementById('cf-done').scrollIntoView({ behavior: 'smooth', block: 'center' });
});
