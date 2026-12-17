// build.mjs 가 만드는 파일이에요. 직접 고치지 말고 build.mjs 를 고치세요.
(function () {
  var DATA = [{"n":"산업안전기사","f":"안전","k":"국가기술자격 · 기사","u":"/certs/industrial-safety-engineer/"},{"n":"산업안전산업기사","f":"안전","k":"국가기술자격 · 산업기사","u":"/certs/industrial-safety-industrial-engineer/"},{"n":"건설안전기사","f":"안전","k":"국가기술자격 · 기사","u":"/certs/construction-safety-engineer/"},{"n":"건설안전산업기사","f":"안전","k":"국가기술자격 · 산업기사","u":"/certs/construction-safety-industrial-engineer/"},{"n":"전기기사","f":"전기","k":"국가기술자격 · 기사","u":"/certs/electrical-engineer/"},{"n":"전기산업기사","f":"전기","k":"국가기술자격 · 산업기사","u":"/certs/electrical-industrial-engineer/"},{"n":"전기공사기사","f":"전기","k":"국가기술자격 · 기사","u":"/certs/electrical-construction-engineer/"},{"n":"전기공사산업기사","f":"전기","k":"국가기술자격 · 산업기사","u":"/certs/electrical-construction-industrial-engineer/"},{"n":"소방설비기사(전기)","f":"소방","k":"국가기술자격 · 기사","u":"/certs/fire-protection-engineer-electrical/"},{"n":"소방설비기사(기계)","f":"소방","k":"국가기술자격 · 기사","u":"/certs/fire-protection-engineer-mechanical/"},{"n":"소방설비산업기사(전기)","f":"소방","k":"국가기술자격 · 산업기사","u":"/certs/fire-protection-industrial-engineer-electrical/"},{"n":"소방설비산업기사(기계)","f":"소방","k":"국가기술자격 · 산업기사","u":"/certs/fire-protection-industrial-engineer-mechanical/"},{"n":"소방시설관리사","f":"소방","k":"국가전문자격","u":"/certs/fire-facility-manager/"},{"n":"정보처리기사","f":"정보통신","k":"국가기술자격 · 기사","u":"/certs/information-processing-engineer/"},{"n":"위험물산업기사","f":"화학·위험물","k":"국가기술자격 · 산업기사","u":"/certs/hazardous-materials-industrial-engineer/"},{"n":"나무의사","f":"농림·수목","k":"국가전문자격","u":"/certs/tree-doctor/"},{"n":"식물보호기사","f":"농림·수목","k":"국가기술자격 · 기사","u":"/certs/plant-protection-engineer/"}];
  var norm = function (s) { return String(s).replace(/s/g, '').toLowerCase(); };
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
