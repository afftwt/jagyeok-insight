/**
 * 자격 인사이트 상담 신청 수신기 (Google Apps Script)
 * 사이트의 상담 신청을 받아 (1) 이 구글 시트에 한 줄씩 저장하고 (2) 알림 이메일을 보냅니다.
 *
 * 설치 방법
 *  1. 구글 드라이브에서 새 스프레드시트를 만들고 이름을 "자격 인사이트 상담 신청"으로 바꿉니다.
 *  2. 메뉴 [확장 프로그램] > [Apps Script] 를 엽니다.
 *  3. 기본 코드를 모두 지우고 이 파일 내용을 붙여 넣습니다.
 *  4. 아래 NOTIFY_TO 의 따옴표 안에 알림 받을 이메일 주소를 넣습니다. 여러 명이면 쉼표로 구분합니다.
 *  5. 저장 > [배포] > [새 배포] > 유형 "웹 앱"
 *       다음 사용자 인증 정보로 실행: 나 / 액세스 권한이 있는 사용자: 모든 사용자
 *     > [배포] > 권한 승인 > "웹 앱 URL"(https://script.google.com/macros/s/.../exec)을 복사합니다.
 *  6. 그 URL을 data/certs.json 의 site.consultEndpoint 에 넣고 node build.mjs 를 실행합니다.
 *
 * 코드를 고친 뒤에는 [배포] > [배포 관리] > 연필 아이콘 > 버전 "새 버전" 으로 다시 배포해야 반영됩니다.
 */

var NOTIFY_TO = 'example@example.com';
var SHEET_NAME = '상담신청';
var HEADERS = ['접수일시', '관심 자격', '최종 학력', '이름', '연락처', '신청 페이지', '처리 상태', '메모', '연락 희망 시간', '문의 내용', '누른 버튼', '신청 직전 페이지', '유입 사이트', '최초 방문 페이지'];

// 신청 페이지 주소 뒤에 붙은 경로 정보(from, ref, src, entry)를 칸으로 나눕니다.
// 예: /consult/?from=column-mid&cert=정보처리기사&ref=/columns/abc/&src=chatgpt.com&entry=/columns/abc/
function route_(page) {
  var out = { from: '', ref: '', src: '', entry: '' };
  ['from', 'ref', 'src', 'entry'].forEach(function (k) {
    var m = new RegExp('[?&]' + k + '=([^&]*)').exec(page || '');
    if (m) { try { out[k] = decodeURIComponent(m[1]); } catch (err) { out[k] = m[1]; } }
  });
  return out;
}

function doPost(e) {
  var p = (e && e.parameter) || {};
  // 스팸 방지: 사람에게 보이지 않는 칸(website)이 채워져 있으면 저장하지 않고 성공처럼 응답
  if (p.website) return json_({ ok: true });

  var phone = String(p.phone || '').replace(/[^0-9]/g, '');
  if (phone.length < 9 || phone.length > 11) return json_({ ok: false, error: 'phone' });
  if (p.agree !== 'Y') return json_({ ok: false, error: 'agree' });

  var row = {
    cert: clip_(p.cert, 40),
    edu: clip_(p.edu, 40),
    name: clip_(p.name, 30),
    phone: phone.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3'),
    page: clip_(p.page, 400),
    time: clip_(p.time, 30),
    msg: clip_(p.msg, 500)
  };

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
    if (sh.getLastRow() === 0) { sh.appendRow(HEADERS); sh.setFrozenRows(1); }
    else if (sh.getLastColumn() < HEADERS.length) sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]); // 새 칸 제목 추가
    var rt = route_(row.page);
    sh.appendRow([new Date(), row.cert, row.edu, row.name, "'" + row.phone, row.page, '신규', '', row.time, row.msg, rt.from, rt.ref, rt.src, rt.entry]);
  } finally {
    lock.releaseLock();
  }

  var when = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm');
  MailApp.sendEmail({
    to: NOTIFY_TO,
    subject: '[자격 인사이트] 새 상담 신청 - ' + row.cert + ' - ' + (row.name || '이름 없음'),
    body: [
      '새 상담 신청이 접수되었습니다.',
      '',
      '관심 자격: ' + row.cert,
      '최종 학력: ' + row.edu,
      '이름: ' + row.name,
      '연락처: ' + row.phone,
      '연락 희망 시간: ' + (row.time || '-'),
      '문의 내용: ' + (row.msg || '-'),
      '신청 페이지: ' + row.page,
      '누른 버튼: ' + (route_(row.page).from || '-') + ' / 신청 직전 페이지: ' + (route_(row.page).ref || '-') + ' / 유입: ' + (route_(row.page).src || '-') + ' / 최초 방문: ' + (route_(row.page).entry || '-'),
      '접수 시각: ' + when,
      '',
      '전체 목록: ' + ss.getUrl()
    ].join('\n')
  });

  return json_({ ok: true });
}

// 브라우저에서 URL을 직접 열었을 때 확인용
function doGet() {
  return json_({ ok: true, service: 'jagyeok-insight consult receiver' });
}

// 시트 수식 주입 방지(=, +, -, @ 로 시작하는 값) + 길이 제한
function clip_(v, n) {
  var s = String(v || '').replace(/[\r\n\t]+/g, ' ').replace(/^\s+|\s+$/g, '').slice(0, n);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
