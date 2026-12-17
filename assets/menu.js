// 모바일 메뉴(햄버거 버튼 + 오른쪽 서랍). 상단 메뉴(nav.gnb)는 960px 이하에서 숨겨지므로,
// 같은 링크를 읽어 서랍 메뉴를 만듭니다. 메뉴를 고칠 때는 build.mjs / src/index.html 의 nav.gnb 만 고치면 돼요.
// 스타일: assets/footer.css 의 .mnav-*
(function () {
  // 버튼 자리: 홈처럼 헤더가 여러 줄이면 data-mnav-host 줄에, 아니면 메뉴가 있는 줄에 넣어요.
  var nav = document.querySelector('header nav.gnb');
  var wrap = nav && (document.querySelector('header [data-mnav-host]') || nav.closest('.wrap'));
  if (!nav || document.querySelector('.mnav-btn')) return;

  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mnav-btn';
  btn.setAttribute('aria-label', '메뉴 열기');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', 'mnav');
  btn.innerHTML = '<span></span><span></span><span></span>';
  wrap.appendChild(btn);

  var panel = document.createElement('div');
  panel.id = 'mnav';
  panel.className = 'mnav';
  panel.hidden = true;
  var html = '<div class="mnav-dim" data-close></div><div class="mnav-panel" role="dialog" aria-modal="true" aria-label="전체 메뉴">' +
    '<div class="mnav-top"><b>전체 메뉴</b><button type="button" class="mnav-x" aria-label="메뉴 닫기" data-close>&times;</button></div><div class="mnav-body">';

  // 자격증: 메가 메뉴의 분야별 목록을 펼침 메뉴로
  var trig = nav.querySelector('.mtrigger');
  var cols = nav.querySelectorAll('.mega .mcol');
  if (trig) {
    html += '<details class="mnav-certs"' + (trig.classList.contains('on') ? ' open' : '') + '><summary' + (trig.classList.contains('on') ? ' class="on"' : '') + '>자격증</summary>';
    cols.forEach(function (c) {
      var hub = c.querySelector('a.mhub');
      html += '<div class="mnav-field">';
      if (hub) {
        var dot = hub.querySelector('.dot');
        html += '<a class="mnav-hub" href="' + hub.getAttribute('href') + '">' + (dot ? dot.outerHTML : '') + hub.childNodes[1].textContent + '</a>';
      }
      c.querySelectorAll('a:not(.mhub):not(.mall)').forEach(function (a) {
        html += '<a href="' + a.getAttribute('href') + '">' + a.textContent + '</a>';
      });
      html += '</div>';
    });
    html += '<a class="mnav-all" href="' + trig.getAttribute('href') + '">자격증 전체 보기 →</a></details>';
  }
  // 나머지 상단 메뉴
  Array.prototype.forEach.call(nav.children, function (el) {
    if (el.tagName === 'A') {
      html += '<a class="mnav-link' + (el.classList.contains('on') ? ' on' : '') + '" href="' + el.getAttribute('href') + '"' + (el.classList.contains('on') ? ' aria-current="page"' : '') + '>' + el.textContent + '</a>';
    } else if (el.classList.contains('has-drop')) {
      // 묶음 메뉴(예: 데이터 ▾): 펼침 메뉴로
      var t = el.querySelector('.dtrigger'), on = t.classList.contains('on');
      html += '<details class="mnav-certs mnav-group"' + (on ? ' open' : '') + '><summary' + (on ? ' class="on"' : '') + '>' + t.firstChild.textContent.trim() + '</summary><div class="mnav-field">';
      el.querySelectorAll('.drop a').forEach(function (a) {
        var b = a.querySelector('b'), s = a.querySelector('span');
        html += '<a class="mnav-sub' + (a.classList.contains('on') ? ' on' : '') + '" href="' + a.getAttribute('href') + '"><b>' + (b ? b.textContent : a.textContent) + '</b>' + (s ? '<span>' + s.textContent + '</span>' : '') + '</a>';
      });
      html += '</div></details>';
    }
  });
  // 상담 버튼: 헤더의 무료 상담 링크를 그대로 사용
  var cta = document.querySelector('header .headercta a.btn:not(.btn-line), header .hdr-cta a.btn:not(.btn-line), header [data-mnav-cta]');
  if (cta) html += '<a class="mnav-cta" href="' + cta.getAttribute('href') + '">무료 상담 신청</a>';
  html += '</div></div>';
  panel.innerHTML = html;
  document.body.appendChild(panel);

  function open() {
    panel.hidden = false;
    document.documentElement.classList.add('mnav-lock');
    btn.setAttribute('aria-expanded', 'true');
    btn.setAttribute('aria-label', '메뉴 닫기');
    void panel.offsetWidth; // 스타일을 먼저 반영해야 열리는 움직임이 보여요
    panel.classList.add('is-open');
    panel.querySelector('.mnav-x').focus();
  }
  function close() {
    panel.classList.remove('is-open');
    document.documentElement.classList.remove('mnav-lock');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', '메뉴 열기');
    setTimeout(function () { if (!panel.classList.contains('is-open')) panel.hidden = true; }, 200);
    btn.focus();
  }
  btn.addEventListener('click', function () { panel.hidden ? open() : close(); });
  panel.addEventListener('click', function (e) {
    if (e.target.closest('[data-close]')) close();
    else if (e.target.closest('a')) { var h = e.target.closest('a').getAttribute('href'); if (h && h.charAt(0) === '#') close(); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) close(); });
  window.addEventListener('resize', function () { if (!panel.hidden && window.innerWidth > 960) close(); });
})();
