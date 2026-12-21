// 관리자 화면(/admin) 비밀번호 설정: GitHub 토큰을 비밀번호로 잠가 admin/vault.json 에 저장합니다.
// 실행: node tools/admin-password.mjs   (토큰·비밀번호는 화면에 보이지 않고, 파일에는 암호화된 값만 남아요)
// 비밀번호를 바꿀 때도, 토큰이 만료돼 새로 만들었을 때도 다시 실행하면 돼요. 실행 뒤 vault.json 을 커밋·push 하세요.
//
// 방식: PBKDF2-SHA256(60만 회)로 비밀번호에서 키를 만들고 AES-256-GCM 으로 토큰을 암호화합니다.
// 저장소가 공개라 vault.json 은 누구나 받을 수 있어요. 그래서 비밀번호는 길게(16자 이상 권장) 정해야 합니다.
import fs from 'node:fs';
import crypto from 'node:crypto';
import readline from 'node:readline';

const REPO = 'afftwt/jagyeok-insight';
const ITER = 600000;
const OUT = 'admin/vault.json';

function ask(q, hidden = true) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = s => { if (s.includes(q)) rl.output.write(q); else rl.output.write(s.includes('\n') || s.includes('\r') ? '\n' : '*'); };
    }
    rl.question(q, a => { rl.close(); resolve(a.trim()); });
  });
}

const token = await ask('GitHub 토큰을 붙여 넣으세요 (화면에는 * 로 보여요): ');
if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(token)) { console.error('\n토큰 모양이 아니에요. github_pat_ 로 시작하는 값을 그대로 붙여 넣어 주세요.'); process.exit(1); }

const res = await fetch(`https://api.github.com/repos/${REPO}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } });
if (!res.ok) { console.error(`\n토큰으로 저장소를 열 수 없어요 (HTTP ${res.status}). 저장소 선택과 권한(Contents: Read and write)을 확인해 주세요.`); process.exit(1); }
const repo = await res.json();
if (!repo.permissions?.push) { console.error('\n이 토큰은 저장소에 쓸 권한이 없어요. Contents 권한을 Read and write 로 만들어 주세요.'); process.exit(1); }
console.log('토큰 확인 완료: 저장소에 쓸 수 있어요.');

const pw = await ask('관리자 비밀번호 (16자 이상 권장, 최소 12자): ');
if (pw.length < 12) { console.error('\n비밀번호가 너무 짧아요. 12자 이상(되도록 16자 이상의 문장형)으로 정해 주세요.'); process.exit(1); }
const pw2 = await ask('한 번 더 입력: ');
if (pw !== pw2) { console.error('\n두 비밀번호가 달라요. 처음부터 다시 실행해 주세요.'); process.exit(1); }

const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
const key = crypto.pbkdf2Sync(pw.normalize('NFC'), salt, ITER, 32, 'sha256');
const c = crypto.createCipheriv('aes-256-gcm', key, iv);
const ct = Buffer.concat([c.update(token, 'utf8'), c.final(), c.getAuthTag()]); // 브라우저 WebCrypto 형식: 암호문 뒤에 태그
fs.mkdirSync('admin', { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ v: 1, kdf: 'PBKDF2-SHA256', iter: ITER, salt: salt.toString('base64'), iv: iv.toString('base64'), ct: ct.toString('base64'), repo: REPO, created: new Date().toISOString().slice(0, 10) }, null, 2) + '\n');
console.log(`\n저장했어요: ${OUT}\n이 파일을 커밋·push 하면 1~2분 뒤부터 자격인사이트.kr/admin 에서 이 비밀번호로 들어갈 수 있어요.`);
