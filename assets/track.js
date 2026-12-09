// 상담 신청 경로 기록: 방문자가 처음 들어온 페이지와 접속 전 사이트(유입 경로)를 브라우저 세션 저장소에만 임시로 기록합니다.
//  - 쿠키를 쓰지 않고, 브라우저 탭을 닫으면 사라지며, 방문만 한 경우에는 어디로도 전송되지 않습니다.
//  - 상담 신청 양식을 보낼 때에만 신청 내용과 함께 전송됩니다 (assets/consult.js, 개인정보처리방침 2항·9항).
//  - 개인정보처리방침 시행일(script 의 data-start) 전에는 아무것도 기록하지 않습니다.
(function () {
  try {
    var s = document.currentScript;
    var start = Date.parse(((s && s.getAttribute('data-start')) || '') + 'T00:00:00+09:00');
    if (!start || Date.now() < start) return;
    if (sessionStorage.getItem('ci_entry')) return; // 세션의 첫 페이지만 기록합니다
    var q = new URLSearchParams(location.search);
    var host = '';
    try { host = new URL(document.referrer).hostname.replace(/^www\./, ''); } catch (e) {}
    if (host === location.hostname.replace(/^www\./, '')) host = ''; // 사이트 안에서 이동한 경우는 유입 경로가 아닙니다
    // 링크에 붙은 출처 표시(utm_source)가 있으면 먼저 씁니다. ChatGPT 는 답변 링크에 utm_source=chatgpt.com 을 붙입니다.
    var src = (q.get('utm_source') || host || 'direct').toLowerCase().slice(0, 40);
    sessionStorage.setItem('ci_entry', JSON.stringify({ p: location.pathname.slice(0, 70), s: src }));
  } catch (e) { /* 저장소를 쓸 수 없는 환경에서는 기록하지 않습니다 */ }
})();
