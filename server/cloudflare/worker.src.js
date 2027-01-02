/* 수신록 「함께」 게시판 서버 — Cloudflare Workers + D1 (2026-12-07 팀장님 「게시판 로딩이 너무 느려 — 구글이 아니어도 좋으니」)
 * 구글 앱스 스크립트(server/Code.js)를 그대로 옮김: 같은 요청 모양 POST text/plain {fn, args:[{…}], tok}, 같은 답 {ok, result|error}
 * 저장: D1 (schema.sql) · 글쓴이 확인: 앱이 보내는 구글 이용 열쇠를 구글 tokeninfo 로 확인 → 메일 → uid(메일 SHA-256 앞 16자리)
 * 설정(일꾼 환경 변수): DB(D1 묶음) · ADMINS(관리자 메일, 쉼표) · G_CLIENT_ID(앱의 구글 OAuth 클라이언트) · TEST_TOKENS="1"(시험 일꾼만 — local-* 열쇠 허락)
 * gTok(구글 자동 잇기)는 비밀번호가 필요해 앱스 스크립트에 그대로 둠 — 앱이 그쪽으로 부름
 * 보안: 우리 앱 주소(ORIGINS)에서 온 요청만 · 모든 요청에 구글 열쇠 · 글·댓글은 별명을 정한 회원만 · 강의록은 대사범·정예원우(연도별)와 회차 권한을 받은 초청원우만
 * 이 파일은 공개 저장소에 있으니 메일·열쇠를 적지 말 것(환경 변수로)
 * 만들기: python3 build.py → worker.js (가상 원우 본보기를 Code.js에서 옮겨 넣음)
 */
const REACTS = ["cheer", "thanks", "with"];
const KINDS = ["thanks", "med", "review", "reading", "diary"];   // diary = 다이어리 일기(2026-12-08, 고른 날만 — 감사일기 칸에 함께 보임)
const MAX_BODY = 6000, MAX_TITLE = 120, MAX_COMMENT = 500, MAX_NICK = 16;
const DEF_CID = "60266983515-oulnc9kb8lf5ce8l14ogngb2l9b5palm.apps.googleusercontent.com";
const DEMO = /*DEMO*/null;
// 등급(2026-12-10 관장님): 대사범 · 정예원우 · 초청원우(예전 이름 「원우」「예비원우」는 ensure()가 한 번 옮기고, 옛 앱이 보내도 바꿔 받음)
const ROLES = ["대사범", "정예원우", "초청원우"], ROLE_OLD = { "원우": "정예원우", "예비원우": "초청원우" };
const LEC_ROLES = ["대사범", "정예원우"];   // 그해 강의록을 모두, 『모소의 아침』도 볼 수 있는 등급 — 관리자도 봄
const roleOf = r => { r = clean(r, 12).trim(); r = ROLE_OLD[r] || r; return ROLES.includes(r) ? r : ""; };

// 보안(2026-12-07 팀장님 「우리 앱 게시글은 절대 다른 곳에서 퍼갈 수 없어야」): ① 우리 앱 주소에서 온 요청만 받음(다른 누리집·주소 없는 요청은 거절)
//   ② 글·댓글도 구글로 이은 「함께」 회원(별명을 정한 사람)에게만 — 예전엔 목록·댓글을 누구나 받아 갈 수 있었음
const ORIGINS = ["https://susinmasters-create.github.io"];
const okOrigin = (o, env) => ORIGINS.includes(o) || (env.TEST_TOKENS === "1" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d{2,5})?$/.test(o));
const corsOf = org => ({ "Access-Control-Allow-Origin": org, "Vary": "Origin", "Access-Control-Allow-Methods": "POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" });
const out = (o, org) => new Response(JSON.stringify(o), { headers: { ...corsOf(org), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
const deny = () => new Response(JSON.stringify({ ok: false, error: "허락되지 않은 곳에서 온 요청이에요" }), { status: 403, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
class E extends Error { constructor(m, x) { super(m); Object.assign(this, x || {}); } }

const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, n);
const ZW = /[​-‏‪-‮⁠-⁤﻿ㅤᅟᅠ]/g;
const nickKey = s => String(s).normalize("NFKC").replace(ZW, "").replace(/\s+/g, "").toLowerCase();
const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID().slice(0, 12);
async function sha(s) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s))); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); }
const isDemo = uid => String(uid).indexOf("demo-") === 0;

// ── 요청이 너무 많을 때(일꾼 하나 안에서 대강 — 구글판과 같은 한도)
const RT = new Map();
function rate(key, lim) { const m = Math.floor(Date.now() / 60000), k = key + ":" + m, n = (RT.get(k) || 0) + 1; RT.set(k, n); if (RT.size > 5000) for (const x of RT.keys()) { if (!x.endsWith(":" + m)) RT.delete(x); } return n <= lim; }

// ── 하루 세 번 알림(웹 푸시, 2026-12-08 팀장님 — 한 사범님의 「아침 8시·낮 12시·밤 10시」 루틴)
// 기기마다 구독 하나(push 표). 일꾼 시계(cron 매시 정각)가 서울 시각으로 그 시에 고른 기기에 보냄. 글 내용은 공개 자료(이달의 인성 묵상·명언)만 — 기록은 보내지 않음
// 서명 열쇠(VAPID)는 처음 한 번 일꾼이 스스로 만들어 kv 'vapid'에 둠(사람 손을 거치는 비밀값 없음). 암호화 = RFC 8291(aes128gcm)
const APP_URL = "https://susinmasters-create.github.io/susin/";
const b64u = u8 => btoa(String.fromCharCode(...new Uint8Array(u8))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64d = s => { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); s += "===".slice((s.length + 3) % 4); return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
const cat = (...a) => { const n = a.reduce((x, y) => x + y.length, 0), o = new Uint8Array(n); let i = 0; for (const y of a) { o.set(y, i); i += y.length; } return o; };
const te = s => new TextEncoder().encode(s);
async function hkdf(salt, ikm, info, len) { const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]); return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, len * 8)); }
let VAPID = null;
async function vapid(env) {
  if (VAPID) return VAPID;
  const r = await env.DB.prepare("SELECT v FROM kv WHERE k='vapid'").first();
  let o = r && JSON.parse(r.v);
  if (!o) {
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    o = { pub: b64u(await crypto.subtle.exportKey("raw", kp.publicKey)), jwk: await crypto.subtle.exportKey("jwk", kp.privateKey) };
    await env.DB.prepare("INSERT INTO kv(k,v) VALUES('vapid',?) ON CONFLICT(k) DO NOTHING").bind(JSON.stringify(o)).run();
    const again = await env.DB.prepare("SELECT v FROM kv WHERE k='vapid'").first(); o = JSON.parse(again.v);   // 동시에 둘이 만들었으면 먼저 넣은 것
  }
  o.key = await crypto.subtle.importKey("jwk", o.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return VAPID = o;
}
async function vapidAuth(env, endpoint) {
  const v = await vapid(env), aud = new URL(endpoint).origin;
  const h = b64u(te(JSON.stringify({ typ: "JWT", alg: "ES256" }))), c = b64u(te(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: APP_URL })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, v.key, te(h + "." + c));
  return `vapid t=${h}.${c}.${b64u(sig)}, k=${v.pub}`;
}
// RFC 8291: 받는 기기의 공개 열쇠(p256dh)·auth 로 한 번 쓰는 열쇠를 만들어 감쌈
async function pushEncrypt(p256dh, auth, text) {
  const ua = b64d(p256dh), au = b64d(auth);
  const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const as = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, kp.privateKey, 256));
  const ikm = await hkdf(au, secret, cat(te("WebPush: info\0"), ua, as), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te("Content-Encoding: aes128gcm\0"), 16), nonce = await hkdf(salt, ikm, te("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, cat(te(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([as.length]), as, ct);   // 머리: salt·기록 크기 4096·열쇠 길이·열쇠
}
async function pushSend(env, row, msg) {
  const body = await pushEncrypt(row.p256dh, row.auth, JSON.stringify(msg));
  const r = await fetch(row.ep, { method: "POST", headers: { Authorization: await vapidAuth(env, row.ep), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "21600", Urgency: "normal", Topic: "susin-" + msg.slot }, body });
  return r.status;
}
const PUSH_HOST = /^https:\/\/([\w-]+\.)*(googleapis\.com|mozilla\.com|mozaws\.net|push\.apple\.com|notify\.windows\.com)\//;
const hourOk = h => (h === -1 || (Number.isInteger(h) && h >= 0 && h <= 23));
async function pushSub(env, a) {
  const s = a.sub || {}, ep = String(s.endpoint || ""), k = s.keys || {};
  if (!PUSH_HOST.test(ep) || ep.length > 800) throw new E("알림 주소가 올바르지 않아요");
  if (!/^[\w-]{80,100}$/.test(k.p256dh || "") || !/^[\w-]{16,30}$/.test(k.auth || "")) throw new E("알림 열쇠가 올바르지 않아요");
  const H = a.h || {}, m = +H.m, n = +H.n, e = +H.e;
  if (![m, n, e].every(hourOk)) throw new E("시각이 올바르지 않아요");
  await env.DB.prepare("INSERT INTO push(ep,p256dh,auth,m,n,e,at,fail) VALUES(?,?,?,?,?,?,?,0) ON CONFLICT(ep) DO UPDATE SET p256dh=excluded.p256dh,auth=excluded.auth,m=excluded.m,n=excluded.n,e=excluded.e,at=excluded.at,fail=0").bind(ep, k.p256dh, k.auth, m, n, e, now()).run();
  return { saved: true };
}
async function pushOff(env, a) { await env.DB.prepare("DELETE FROM push WHERE ep=?").bind(String(a.endpoint || "")).run(); return { off: true }; }
async function pushTest(env, a) {
  const row = await env.DB.prepare("SELECT * FROM push WHERE ep=?").bind(String(a.endpoint || "")).first();
  if (!row) throw new E("이 기기는 아직 알림을 켜지 않았어요");
  const slot = ["m", "n", "e"].includes(a.slot) ? a.slot : "m";
  const st = await pushSend(env, row, await pushMsg(slot, kstNow()));
  if (st === 404 || st === 410) { await env.DB.prepare("DELETE FROM push WHERE ep=?").bind(row.ep).run(); throw new E("이 기기의 알림이 끊겼어요 — 「알림 끄기」 뒤 다시 켜 주세요"); }
  if (st >= 300) throw new E("알림을 보내지 못했어요(" + st + ")");
  return { sent: true };
}
const kstNow = () => { const d = new Date(Date.now() + 9 * 3600e3); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), key: d.toISOString().slice(0, 10), doy: Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5) }; };
// 낮 12시 — 도장에서 수련생을 만나기 전에 건넬 만한 말(출처가 분명한 것만)
const NOON = [
  ["교육은 세상을 바꿀 수 있는 가장 강력한 무기입니다.", "넬슨 만델라"],
  ["가르치는 것은 두 번 배우는 것이다.", "조제프 주베르"],
  ["배우고 때때로 익히면 또한 기쁘지 아니한가.", "공자, 『논어』"],
  ["세 사람이 길을 가면 그 가운데 반드시 나의 스승이 있다.", "공자, 『논어』"],
  ["가르치고 배우며 함께 자란다(교학상장).", "『예기』 학기"],
  ["푸른색은 쪽에서 나왔지만 쪽보다 더 푸르다(청출어람).", "순자"],
  ["천 리 길도 발아래 한 걸음에서 시작된다.", "노자, 『도덕경』 64장"],
  ["남을 이기는 사람은 힘이 있고, 자기를 이기는 사람은 강하다.", "노자, 『도덕경』 33장"],
  ["백 번 듣는 것이 한 번 보는 것만 못하다.", "『한서』"],
  ["가장 큰 영광은 한 번도 넘어지지 않는 데 있지 않고, 넘어질 때마다 일어서는 데 있다.", "올리버 골드스미스"],
  ["가르침으로 가는 길은 멀지만, 본보기로 가는 길은 짧고 확실하다.", "세네카, 『루킬리우스에게 보낸 도덕 서한』 6"],
  ["본보기는 다른 사람에게 영향을 주는 데 중요한 것이 아니라 유일한 것이다.", "알베르트 슈바이처"],
  ["마음은 채워야 할 그릇이 아니라 지펴야 할 불이다.", "플루타르코스"],
  ["우리가 되풀이하는 것이 곧 우리다. 탁월함은 행동이 아니라 습관이다.", "윌 듀랜트"],
  ["아는 사람은 좋아하는 사람만 못하고, 좋아하는 사람은 즐기는 사람만 못하다.", "공자, 『논어』 옹야"],
  ["성공은 날마다 되풀이한 작은 노력의 합이다.", "로버트 콜리어"],
  ["칭찬은 고래도 춤추게 한다.", "켄 블랜차드 책의 한국어판 제목(원제 Whale Done!)"],
  ["물방울이 돌을 뚫는다.", "오비디우스, 『흑해에서 보낸 편지』"],
  ["낙숫물이 댓돌을 뚫는다.", "우리 속담"],
  ["아는 것을 안다 하고 모르는 것을 모른다 하는 것, 이것이 아는 것이다.", "공자, 『논어』"]
];
async function pushMsg(slot, t) {
  if (slot === "n") { const [q, w] = NOON[t.doy % NOON.length]; return { slot, title: "도장에서 건넬 한마디", body: q + " — " + w, url: APP_URL + "?go=today" }; }
  if (slot === "e") return { slot, title: "오늘을 돌아봐요 🌙", body: "지금 감정 · 감사한 일/다행인 일 · 나의 강점 · 오늘의 기여 · 원우에게 전하고 싶은 마음 — 하나 이상 적어 보세요", url: APP_URL + "?go=thx" };
  let line = "";
  try { const r = await fetch(`${APP_URL}med/${t.key.slice(0, 7)}.json`, { cf: { cacheTtl: 3600 } }); if (r.ok) { const L = await r.json(), x = (L || []).find(v => v && v.d === t.key); if (x && x.q) line = x.q + (x.who ? " — " + x.who : ""); } } catch (_) {}
  return { slot, title: "살아 있음에 감사합니다 🙏", body: "나를 살리는 오늘의 문장" + (line ? "\n" + line : " — 「묵상」에서 만나요"), url: APP_URL + "?go=qt" };
}
// 일꾼 시계(매시 정각): 서울 시각으로 그 시를 고른 기기에 — 사라진 구독(404·410)은 지우고, 열 번 넘게 실패하면 지움
async function pushTick(env) {
  const t = kstNow(), rows = (await env.DB.prepare("SELECT * FROM push WHERE m=?1 OR n=?1 OR e=?1").bind(t.h).all()).results || [];
  const cache = {}, jobs = [];
  for (const row of rows) for (const slot of ["m", "n", "e"]) if (row[slot] === t.h) { jobs.push({ row, slot }); break; }
  const gone = [], bad = [], ok = [];
  for (let i = 0; i < jobs.length; i += 40) {   // 한 번에 40개씩(바깥 요청 한도 안에서) — 하나가 실패해도 나머지는 그대로
    const part = jobs.slice(i, i + 40), res = await Promise.allSettled(part.map(async j => pushSend(env, j.row, cache[j.slot] || (cache[j.slot] = await pushMsg(j.slot, t)))));
    res.forEach((r, k) => { const ep = part[k].row.ep; if (r.status !== "fulfilled") return console.error("push", r.reason);
      const st = r.value; if (st === 404 || st === 410) gone.push(ep); else if (st >= 400 && st < 500) bad.push(ep); else if (st < 300) ok.push(ep); });
  }
  const D = env.DB, Q = [...gone.map(ep => D.prepare("DELETE FROM push WHERE ep=?").bind(ep)), ...bad.map(ep => D.prepare("UPDATE push SET fail=fail+1 WHERE ep=?").bind(ep)), ...ok.map(ep => D.prepare("UPDATE push SET fail=0 WHERE ep=? AND fail>0").bind(ep))];
  for (let i = 0; i < Q.length; i += 50) await D.batch(Q.slice(i, i + 50));
  await D.prepare("DELETE FROM push WHERE fail>10").run();
}
const PUSH_F = { pushKey: async env => ({ key: (await vapid(env)).pub }), pushSub, pushOff, pushTest };

export default {
  async fetch(req, env, ctx) {
    const org = req.headers.get("Origin") || "";
    { const g = req.method === "GET" && /^\/magimg\/([0-9a-f]{32})$/.exec(new URL(req.url).pathname); if (g) return magImg(env, ctx, g[1]); }   // 매거진 그림(<img>는 Origin 을 안 보냄) — 짐작할 수 없는 32자 주소로만
    if (!okOrigin(org, env)) return deny();
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsOf(org) });
    if ((req.method === "GET" || req.method === "HEAD") && new URL(req.url).pathname === "/bgm") return bgm(req, env, ctx, org);   // 배경 음악(2026-12-08) — 앱 주소에서 온 것만
    if (req.method !== "POST") return deny();
    const out1 = o => out(o, org);
    const body = await req.text(); if (body.length > 65536) return out1({ ok: false, error: "한 번에 보내는 글이 너무 길어요" });
    let q = {}; try { q = JSON.parse(body || "{}"); } catch (_) { return out1({ ok: false, error: "요청을 읽지 못했습니다" }); }
    const fn = String(q.fn || ""), a = (q.args || [])[0] || {}, tok = typeof q.tok === "string" ? q.tok : "";
    try {
      const tk = tok ? (await sha(tok)).slice(0, 16) : "anon:" + (req.headers.get("CF-Connecting-IP") || "");
      const ip = req.headers.get("CF-Connecting-IP") || "";   // 열쇠를 바꿔 가며 보내도 IP로 함께 막음(2026-12-08 보안 점검)
      if (!rate("rt:" + tk, tok ? 90 : 30) || !rate("ip:" + ip, 150) || !rate("rtall", 3000) || ((PUSH_F[fn] || fn === "act") && !rate("ipw:" + ip, 20))) return out1({ ok: false, error: "잠시 뒤 다시 해 주세요(요청이 너무 많아요)" });
      if (fn === "gTok") return out1({ ok: true, result: await gTok(env, a) });
      if (PUSH_F[fn]) return out1({ ok: true, result: await PUSH_F[fn](env, a) });
      if (fn === "act") return out1({ ok: true, result: await act(env, a, tok, ctx) });   // 관리자 스튜디오 쓰임 기록(2026-12-08) — 구글 열쇠가 없어도 기기 번호로   // 알림(2026-12-08) — 구글 연결 없이도, 앱 주소에서 온 것만   // 구글 자동 잇기(2026-12-08 앱스 스크립트에서 옮김) — 회원 열쇠 없이, 앱 주소에서 온 것만
      const F = { list, comments, join, upsert, remove, react, comment, uncomment, report, hide, leave, members, reports, mine, setRole, lectures, lecture, lecImg, mags, mag, studio, wipe, hello, agree, grades, lecGrant };
      if (!F[fn]) return out1({ ok: false, error: "모르는 요청: " + fn });
      await ensure(env);
      const me = await who(env, tok, ctx, q.ts);   // 열쇠 없이 볼 수 있는 것은 없음
      if (!me) return out1({ ok: false, auth: false, error: "구글 연결이 필요해요" });
      if ((fn === "list" || fn === "comments") && !me.nick) return out1({ ok: false, error: "먼저 별명을 정해 주세요 — 게시판 글은 「함께」 원우만 볼 수 있어요" });
      return out1({ ok: true, result: await F[fn](env, a, me) });
    } catch (err) { if (!(err instanceof E)) console.error(fn, err); return out1({ ok: false, error: err instanceof E ? String(err.message) : "서버에서 잠시 문제가 생겼어요 — 조금 뒤 다시 해 주세요", ...(err && err.lec === false ? { lec: false } : {}) }); }
  },
  async scheduled(ev, env, ctx) { ctx.waitUntil(pushTick(env).catch(e => console.error("pushTick", e))); if (kstNow().h === 4) ctx.waitUntil(env.DB.prepare("DELETE FROM uact WHERE day < ?").bind(new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10)).run().catch(e => console.error("uact prune", e))); }   // 쓰임 기록은 1년 지나면 지움(방침 3절)
};

// ── 구글 자동 잇기(2026-12-08 팀장님 「Cloudflare로 합쳐 줘」 — 예전 앱스 스크립트 gTok_과 같은 일): 로그인 코드·다시 받기 열쇠 → 이용 열쇠
//    앱의 OAuth 비밀번호는 일꾼 비밀 칸 G_CLIENT_SECRET에만(cf_deploy.py secret — 팀장님이 넣음). 열쇠는 저장하지 않고 바로 돌려줌
const G_CID = "60266983515-oulnc9kb8lf5ce8l14ogngb2l9b5palm.apps.googleusercontent.com";   // 공개 값(앱 파일에도 있음)
async function gTok(env, o) {
  o = o || {}; const sec = String(env.G_CLIENT_SECRET || "");
  if (o.op === "ready") return { ready: !!sec };
  if (!sec) throw new Error("구글 자동 잇기가 아직 준비되지 않았어요");
  let p;
  if (o.op === "code") { const code = String(o.code || ""); if (!/^[\w\/.\-]{10,400}$/.test(code)) throw new Error("구글 로그인 코드 모양이 아닙니다"); p = { code, client_id: G_CID, client_secret: sec, redirect_uri: "postmessage", grant_type: "authorization_code" }; }
  else if (o.op === "refresh") { const rt = String(o.rt || ""); if (!/^[\w\/.\-]{10,600}$/.test(rt)) throw new Error("다시 받기 열쇠 모양이 아닙니다"); p = { refresh_token: rt, client_id: G_CID, client_secret: sec, grant_type: "refresh_token" }; }
  else throw new Error("없는 요청입니다");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(p) });
  let j = {}; try { j = await r.json(); } catch (_) {}
  if (r.status !== 200 || !j.access_token) throw new Error(j.error === "invalid_grant" ? "구글 잇기가 끝났어요 (invalid_grant) — 「구글 드라이브에 잇기」를 한 번 눌러 주세요" : "구글 열쇠를 받지 못했어요 (" + (j.error || r.status) + ")");
  return { access_token: j.access_token, expires_in: j.expires_in || 3600, refresh_token: j.refresh_token || "", scope: j.scope || "" };
}

// ── 누구인가(구글 이용 열쇠 → 메일). 확인한 열쇠는 10분 기억(Cloudflare 캐시)
const TOKC = new Map();
async function who(env, tok, ctx, ts) {
  if (!tok || !/^[\w\-.~+\/]{6,2048}$/.test(tok)) return null;
  let id = null;
  if (/^local-/.test(tok)) { if (env.TEST_TOKENS !== "1" || !env.TEST_SECRET || ts !== env.TEST_SECRET || !/^local-[a-z0-9]{1,20}$/.test(tok)) return null; id = { uid: "t-" + tok.slice(6), email: tok + "@test.local", test: tok === "local-a" }; }
  else {
    if (tok.length < 20) return null;
    const tk = (await sha("tk:" + tok)).slice(0, 32), m = TOKC.get(tk);
    if (m && m.exp > Date.now()) id = m.id;   // workers.dev 주소에선 caches.default가 안 남을 수 있어 일꾼 기억에도(10분)
    const ck = new Request("https://tok.cache/" + tk), cache = caches.default;
    if (!id) { const hit = await cache.match(ck); if (hit) id = await hit.json(); }
    if (!id) {
      const r = await fetch("https://oauth2.googleapis.com/tokeninfo?access_token=" + encodeURIComponent(tok)); if (r.status !== 200) return null;
      const j = await r.json(); if (!j.email || String(j.email_verified) !== "true") return null;
      const CID = env.G_CLIENT_ID || DEF_CID; if (j.aud !== CID && j.azp !== CID) return null;   // 이 앱에서 받은 열쇠만
      const email = String(j.email).toLowerCase(); id = { uid: (await sha(email)).slice(0, 16), email };
      ctx.waitUntil(cache.put(ck, new Response(JSON.stringify(id), { headers: { "Cache-Control": "max-age=600" } })));
    }
    if (!(m && m.id === id)) { if (TOKC.size > 500) TOKC.clear(); TOKC.set(tk, { id, exp: Date.now() + 600000 }); }
  }
  const u = await env.DB.prepare("SELECT nick, role FROM users WHERE uid=?").bind(id.uid).first();
  return { uid: id.uid, email: id.email, nick: u ? String(u.nick || "") : "", role: u ? String(u.role || "") : "", admin: !!id.test || admins(env).includes(id.email) };
}
const admins = env => String(env.ADMINS || "").toLowerCase().split(/[,\s]+/).filter(Boolean);
async function roles(env) { const o = {}; const R = await env.DB.prepare("SELECT uid, role FROM users WHERE role<>'' AND uid NOT LIKE 'demo-%'").all(); for (const u of R.results) o[u.uid] = String(u.role); return o; }

// ── 등급의 해(2026-12-10): uroles = 사람마다 「그해의 등급」, lecgrant = 참석한 모임의 강의록 권한, agree = 책 수록 동의
//    users.role 은 늘 「올해 등급」(게시판 표지). 그해 줄이 없으면 바로 앞해 등급이 이어짐 → 해가 바뀌면 ensure()가 users.role 을 다시 맞춤
const thisYear = () => kstNow().y;
let ENSURED = 0;
async function ensure(env) {
  const Y = thisYear(); if (ENSURED === Y) return; const D = env.DB;
  await D.batch([D.prepare("CREATE TABLE IF NOT EXISTS uroles (uid TEXT NOT NULL, y INTEGER NOT NULL, role TEXT DEFAULT '', PRIMARY KEY (uid, y))"),
    D.prepare("CREATE TABLE IF NOT EXISTS lecgrant (uid TEXT NOT NULL, k TEXT NOT NULL, at TEXT DEFAULT '', PRIMARY KEY (uid, k))"),
    D.prepare("CREATE TABLE IF NOT EXISTS agree (uid TEXT PRIMARY KEY, book TEXT DEFAULT '', at TEXT DEFAULT '')")]);
  if (!(await D.prepare("SELECT v FROM kv WHERE k='roles26'").first())) await D.batch([   // 처음 한 번: 등급 이름을 새 이름으로, 지금 등급을 2026년 등급으로
    D.prepare("UPDATE users SET role='정예원우' WHERE role='원우'"), D.prepare("UPDATE users SET role='초청원우' WHERE role='예비원우'"),
    D.prepare("INSERT OR IGNORE INTO uroles(uid,y,role) SELECT uid, 2026, role FROM users WHERE role<>'' AND uid NOT LIKE 'demo-%'"),
    D.prepare("INSERT INTO kv(k,v) VALUES('roles26','done') ON CONFLICT(k) DO NOTHING")]);
  await D.prepare("UPDATE users SET role=(SELECT r.role FROM uroles r WHERE r.uid=users.uid AND r.y<=?1 ORDER BY r.y DESC LIMIT 1) WHERE uid IN (SELECT uid FROM uroles WHERE y<=?1)").bind(Y).run();
  ENSURED = Y;
}
// 그 해의 등급 — 그해 줄, 없으면 앞선 해 가운데 가장 가까운 것(없으면 빈칸)
const roleIn = (L, y) => { let b = null; for (const r of L) if (r.y <= y && (!b || r.y > b.y)) b = r; return b ? String(b.role || "") : ""; };
const lecYear = l => { const m = /(20\d\d)/.exec(String(l.date || "") + " " + String(l.grp || "")); return m ? +m[1] : 2026; };
const lecKey = l => String(l.date || "").trim() || String(l.grp || "").trim();   // 모임 하나 = 모임 날짜(없으면 모임 이름)
// 강의록 권한: all(관리자·대사범) · 정예원우였던 해 · 참석한 모임. 올해 등급이 없는 사람(새 회원·등급을 뺀 사람)은 아무것도 못 봄
async function lecPerm(env, me) {
  if (!me) return { any: false, can: () => false }; if (me.admin) return { any: true, all: true, can: () => true };
  if (!me.nick || !ROLES.includes(me.role)) return { any: false, can: () => false };
  if (me.role === "대사범") return { any: true, all: true, can: () => true };
  const [R, G] = await Promise.all([env.DB.prepare("SELECT y, role FROM uroles WHERE uid=?").bind(me.uid).all(), env.DB.prepare("SELECT k FROM lecgrant WHERE uid=?").bind(me.uid).all()]);
  const L = R.results, g = new Set(G.results.map(x => x.k)), full = y => LEC_ROLES.includes(roleIn(L, y));
  return { any: g.size > 0 || L.some(r => LEC_ROLES.includes(r.role)), all: false, can: l => full(lecYear(l)) || g.has(lecKey(l)) };
}
const bookOk = me => !!(me && (me.admin || (me.nick && LEC_ROLES.includes(me.role))));   // 『모소의 아침』 — 올해 등급이 대사범·정예원우
// 앱을 열 때 한 번: 내 등급·강의록·책 열쇠·책 수록 동의. 책은 잠가서(암호) 올려 두고 여는 열쇠만 여기서 줌(일꾼 비밀 칸 BOOK_KEY)
async function hello(env, a, me) {
  const g = await env.DB.prepare("SELECT book FROM agree WHERE uid=?").bind(me.uid).first(), bk = bookOk(me);
  return { nick: me.nick, role: me.role, admin: me.admin, lec: (await lecPerm(env, me)).any, book: bk, key: bk ? String(env.BOOK_KEY || "") : "", agree: g ? String(g.book || "") : "" };
}
async function agree(env, a, me) {   // 책 수록 동의: y(동의)·n(동의하지 않음) — 언제든 바꿀 수 있음
  const v = a.v === "y" ? "y" : a.v === "n" ? "n" : ""; if (!v) throw new E("동의 여부를 알 수 없어요");
  await env.DB.prepare("INSERT INTO agree(uid,book,at) VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET book=excluded.book, at=excluded.at").bind(me.uid, v, now()).run(); return { v };
}

// ── 별명 정하기(처음 한 번, 바꾸기도)
async function join(env, a, me) {
  if (a.auto && me.nick) return { uid: me.uid, nick: me.nick, admin: me.admin, kept: true };   // 앱이 저절로 지어 준 별명(2026-12-10)은 이미 정한 별명을 덮지 않음
  const nick = clean(a.nick, MAX_NICK).normalize("NFKC").replace(ZW, "").replace(/\s+/g, " ").trim(); if (nick.length < 2) throw new E("별명은 두 글자 이상으로 지어 주세요");
  if (!me.admin && /관리자|운영자|수신록|admin|susin/.test(nickKey(nick))) throw new E("쓸 수 없는 별명이에요");
  const L = (await env.DB.prepare("SELECT uid, email, nick FROM users").all()).results, AD = admins(env);
  const dup = L.find(x => nickKey(x.nick) === nickKey(nick) && x.uid !== me.uid && !(me.admin && AD.includes(String(x.email || "").toLowerCase())));   // 관리자 계정끼리는 같은 별명 허락
  if (dup) throw new E("이미 쓰는 별명이에요 — 다른 별명을 골라 주세요");
  const D = env.DB;
  await D.batch([
    D.prepare("INSERT INTO users(uid,email,nick,at,role) VALUES(?,?,?,?,'') ON CONFLICT(uid) DO UPDATE SET nick=excluded.nick").bind(me.uid, me.email, nick, now()),
    D.prepare("UPDATE posts SET nick=? WHERE uid=?").bind(nick, me.uid),
    D.prepare("UPDATE comments SET nick=? WHERE uid=?").bind(nick, me.uid)]);
  return { uid: me.uid, nick, admin: me.admin };
}

// ── 글
async function list(env, a, me) {
  await demoSeed(env);
  const KS = a.kind === "book" ? ["review", "reading"] : a.kind === "thanks" ? ["thanks", "diary"] : null, kind = KINDS.includes(a.kind) ? a.kind : "", before = String(a.before || ""), lim = Math.max(1, Math.min(+a.limit || 20, 120)),
    mine = !!a.mine, by = a.sort === "updated" ? "updated" : "created", hid = !!(a.hidden && me && me.admin);
  const W = [hid ? "hidden<>''" : "hidden=''"], B = [];
  const ks = KS || (kind ? [kind] : KINDS); W.push("kind IN (" + ks.map(() => "?").join(",") + ")"); B.push(...ks);
  if (mine) { if (!me) return { posts: [], more: false, me: null }; W.push("uid=?"); B.push(me.uid); }
  if (before) { W.push(by + "<?"); B.push(before); }
  const P = (await env.DB.prepare(`SELECT * FROM posts WHERE ${W.join(" AND ")} ORDER BY ${by} DESC LIMIT ?`).bind(...B, lim + 1).all()).results;
  const page = P.slice(0, lim), ids = page.map(p => p.pid), RO = await roles(env);
  let R = [], C = [];
  if (ids.length) {
    const ph = ids.map(() => "?").join(",");
    R = (await env.DB.prepare(`SELECT pid, uid, r FROM reacts WHERE pid IN (${ph})`).bind(...ids).all()).results;
    C = (await env.DB.prepare(`SELECT * FROM comments WHERE hidden='' AND pid IN (${ph}) ORDER BY at`).bind(...ids).all()).results;
  }
  return {
    posts: page.map(p => ({
      pid: p.pid, nick: p.nick, role: RO[p.uid] || "", kind: p.kind, title: p.title, body: p.body, date: p.date, tag: p.tag, img: p.img || "", demo: isDemo(p.uid), hidden: hid ? String(p.hidden) : "", created: p.created, updated: p.updated, mine: !!(me && p.uid === me.uid),
      re: REACTS.reduce((o, r) => (o[r] = R.filter(x => x.pid === p.pid && x.r === r).length, o), {}), my: me ? R.filter(x => x.pid === p.pid && x.uid === me.uid).map(x => x.r) : [],
      nc: C.filter(c => c.pid === p.pid).length, cm: a.cm ? cmView(C.filter(c => c.pid === p.pid), p.uid, me, RO) : undefined
    })),
    more: P.length > lim, me: me ? { nick: me.nick, admin: me.admin, role: me.role, lec: (await lecPerm(env, me)).any } : null
  };
}
async function upsert(env, a, me) {
  if (!me.nick) throw new E("먼저 별명을 정해 주세요");
  const wid = clean(a.wid, 40), body = clean(a.body, MAX_BODY), title = clean(a.title, MAX_TITLE), t = now(); if (!wid || !body.trim()) throw new E("빈 글은 올리지 않아요");
  if (!KINDS.includes(a.kind)) throw new E("이 갈래는 게시판에 올리지 않아요");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(a.date || "")) ? String(a.date) : "", img = /^https:\/\/([\w-]+\.)*(kakaocdn\.net|daumcdn\.net|nl\.go\.kr|aladin\.co\.kr|yes24\.com|kyobobook\.co\.kr|googleusercontent\.com|books\.google\.com|wikimedia\.org)\/[^\s"'<>]{1,380}$/.test(String(a.img || "")) ? String(a.img) : "", tag = clean(a.tag, 60);
  const p = await env.DB.prepare("SELECT pid FROM posts WHERE uid=? AND wid=?").bind(me.uid, wid).first();
  if (p) { await env.DB.prepare("UPDATE posts SET nick=?,kind=?,title=?,body=?,date=?,tag=?,img=?,updated=? WHERE pid=?").bind(me.nick, a.kind, title, body, date, tag, img, t, p.pid).run(); return { pid: p.pid }; }
  const n = await env.DB.prepare("SELECT COUNT(*) n FROM posts WHERE uid=? AND substr(created,1,10)=?").bind(me.uid, t.slice(0, 10)).first();
  if ((n?.n || 0) >= 60) throw new E("오늘은 더 올릴 수 없어요");
  const pid = uuid();
  await env.DB.prepare("INSERT INTO posts(pid,uid,nick,wid,kind,title,body,date,tag,created,updated,hidden,img) VALUES(?,?,?,?,?,?,?,?,?,?,?,'',?)").bind(pid, me.uid, me.nick, wid, a.kind, title, body, date, tag, t, t, img).run();
  return { pid };
}
async function remove(env, a, me) {
  const p = await env.DB.prepare("SELECT pid, hidden FROM posts WHERE uid=? AND (wid=? OR pid=?) LIMIT 1").bind(me.uid, String(a.wid || "\u0000"), String(a.pid || "\u0000")).first(); if (!p) return { gone: true };
  if (p.hidden) { await env.DB.prepare("UPDATE posts SET body=' ', title='' WHERE pid=?").bind(p.pid).run(); return { gone: true }; }   // 관리자가 가린 글은 줄을 남겨 가림을 이어 감
  const D = env.DB; await D.batch([D.prepare("DELETE FROM posts WHERE pid=?").bind(p.pid), D.prepare("DELETE FROM reacts WHERE pid=?").bind(p.pid), D.prepare("DELETE FROM comments WHERE pid=?").bind(p.pid)]);
  return { gone: true };
}
const live = async (env, pid) => !!(await env.DB.prepare("SELECT 1 FROM posts WHERE pid=? AND hidden=''").bind(pid).first());
async function react(env, a, me) {
  if (!REACTS.includes(a.r)) throw new E("모르는 격려"); const pid = clean(a.pid, 20); if (!(await live(env, pid))) throw new E("없는 글이에요");
  const x = await env.DB.prepare("SELECT 1 FROM reacts WHERE pid=? AND uid=? AND r=?").bind(pid, me.uid, a.r).first();
  if (x) { await env.DB.prepare("DELETE FROM reacts WHERE pid=? AND uid=? AND r=?").bind(pid, me.uid, a.r).run(); return { on: false }; }
  await env.DB.prepare("INSERT OR IGNORE INTO reacts(pid,uid,r,at) VALUES(?,?,?,?)").bind(pid, me.uid, a.r, now()).run(); return { on: true };
}
function cmView(L, au, me, RO) { return L.slice().sort((x, y) => String(x.at).localeCompare(String(y.at))).slice(-60).map(c => ({ cid: c.cid, nick: c.nick, role: RO[c.uid] || "", text: c.text, at: c.at, author: !!(au && c.uid === au), demo: isDemo(c.uid), mine: !!(me && c.uid === me.uid) })); }
async function comments(env, a, me) {
  const RO = await roles(env), post = await env.DB.prepare("SELECT uid, hidden FROM posts WHERE pid=?").bind(String(a.pid || "")).first(); if (!post || (post.hidden && !(me && me.admin))) return [];
  const L = (await env.DB.prepare("SELECT * FROM comments WHERE pid=? AND hidden='' ORDER BY at").bind(String(a.pid)).all()).results; return cmView(L, post.uid, me, RO);
}
async function comment(env, a, me) {
  if (!me.nick) throw new E("먼저 별명을 정해 주세요"); const text = clean(a.text, MAX_COMMENT).trim(); if (!text) throw new E("빈 댓글이에요");
  const pid = clean(a.pid, 20); if (!(await live(env, pid))) throw new E("없는 글이에요");
  const t = now(), n = await env.DB.prepare("SELECT COUNT(*) n FROM comments WHERE uid=? AND substr(at,1,10)=?").bind(me.uid, t.slice(0, 10)).first();
  if ((n?.n || 0) >= 150) throw new E("오늘은 댓글을 더 달 수 없어요");
  const cid = uuid(); await env.DB.prepare("INSERT INTO comments(cid,pid,uid,nick,text,at,hidden) VALUES(?,?,?,?,?,?,'')").bind(cid, pid, me.uid, me.nick, text, t).run(); return { cid };
}
async function uncomment(env, a, me) {
  if (me.admin) await env.DB.prepare("DELETE FROM comments WHERE cid=?").bind(String(a.cid || "")).run();
  else await env.DB.prepare("DELETE FROM comments WHERE cid=? AND uid=?").bind(String(a.cid || ""), me.uid).run();
  return { gone: true };
}
async function report(env, a, me) {
  const t = now(), n = await env.DB.prepare("SELECT COUNT(*) n FROM reports WHERE uid=? AND substr(at,1,10)=?").bind(me.uid, t.slice(0, 10)).first(); if ((n?.n || 0) >= 10) throw new E("오늘은 더 알릴 수 없어요");
  await env.DB.prepare("INSERT INTO reports(at,uid,pid,cid,why) VALUES(?,?,?,?,?)").bind(t, me.uid, clean(a.pid, 20), clean(a.cid, 20), clean(a.why, 300)).run();
  return { ok: true };   // 관리자에게는 앱의 「관리」 → 신고 목록과 알림으로(메일은 앱스 스크립트에서만 됐음)
}
async function hide(env, a, me) { if (!me.admin) throw new E("관리자만 할 수 있어요"); await env.DB.prepare("UPDATE posts SET hidden=? WHERE pid=?").bind(a.on === false ? "" : "관리자", String(a.pid || "")).run(); return { ok: true }; }
// 내가 올린 글 번호 목록(기기마다 다른 「올린 글」 기억과 맞추려고)
async function mine(env, a, me) { return (await env.DB.prepare("SELECT wid, pid FROM posts WHERE uid=?").bind(me.uid).all()).results.map(p => ({ wid: p.wid, pid: p.pid })); }
// 함께하기 그만두기: 내 글·댓글·격려(·회원 줄)를 모두 지움
async function leave(env, a, me) {
  const D = env.DB, Q = [D.prepare("DELETE FROM reacts WHERE pid IN (SELECT pid FROM posts WHERE uid=?)").bind(me.uid), D.prepare("DELETE FROM comments WHERE pid IN (SELECT pid FROM posts WHERE uid=?)").bind(me.uid),
    D.prepare("DELETE FROM posts WHERE uid=?").bind(me.uid), D.prepare("DELETE FROM comments WHERE uid=?").bind(me.uid), D.prepare("DELETE FROM reacts WHERE uid=?").bind(me.uid)];
  if (a.forget) Q.push(D.prepare("DELETE FROM users WHERE uid=?").bind(me.uid), D.prepare("DELETE FROM uact WHERE uid=?").bind(me.uid), D.prepare("DELETE FROM uacc WHERE uid=?").bind(me.uid), D.prepare("DELETE FROM uroles WHERE uid=?").bind(me.uid), D.prepare("DELETE FROM lecgrant WHERE uid=?").bind(me.uid), D.prepare("DELETE FROM agree WHERE uid=?").bind(me.uid));
  await D.batch(Q); return { gone: true };
}
// ── 관리자
async function members(env, a, me) {
  if (!me.admin) throw new E("관리자만 볼 수 있어요"); const A = admins(env);
  const L = (await env.DB.prepare("SELECT u.*, (SELECT COUNT(*) FROM posts p WHERE p.uid=u.uid) n FROM users u").all()).results;
  return L.map(u => ({ nick: String(u.nick), role: isDemo(u.uid) ? "" : String(u.role || ""), email: String(u.email || ""), admin: A.includes(String(u.email).toLowerCase()), demo: isDemo(u.uid), at: String(u.at), posts: u.n }))
    .sort((x, y) => (y.admin - x.admin) || String(x.nick).localeCompare(String(y.nick), "ko"));
}
async function reports(env, a, me) {
  if (!me.admin) throw new E("관리자만 볼 수 있어요");
  const L = (await env.DB.prepare("SELECT * FROM reports ORDER BY id DESC LIMIT 100").all()).results, res = [];
  for (const r of L) {
    const p = r.pid ? await env.DB.prepare("SELECT nick,title,body,hidden FROM posts WHERE pid=?").bind(r.pid).first() : null, c = r.cid ? await env.DB.prepare("SELECT nick,text FROM comments WHERE cid=?").bind(r.cid).first() : null;
    res.push({ at: String(r.at), why: String(r.why), pid: String(r.pid), cid: String(r.cid), nick: c ? String(c.nick) : p ? String(p.nick) : "", text: String(c ? c.text : p ? (p.title ? p.title + " — " : "") + p.body : "(지워진 글)").slice(0, 200), hidden: p ? String(p.hidden) : "", gone: !p });
  }
  return res;
}
async function setRole(env, a, me) {   // y = 어느 해의 등급(없으면 올해). 별명이 같은 사람이 있을 수 있어 uid가 오면 uid로
  if (!me.admin) throw new E("관리자만 할 수 있어요"); const D = env.DB;
  const u = a.uid ? await D.prepare("SELECT uid FROM users WHERE uid=?").bind(String(a.uid)).first() : await D.prepare("SELECT uid FROM users WHERE nick=?").bind(String(a.nick || "")).first(); if (!u) throw new E("그 별명을 찾지 못했어요");
  const Y = thisYear(), y = Math.floor(+a.y || Y), role = roleOf(a.role); if (!(y >= 2026 && y <= Y + 1)) throw new E("그 해의 등급은 정할 수 없어요"); if (role === "" && String(a.role || "").trim()) throw new E("모르는 등급이에요");
  const Q = [];
  if (y < Y) { const L = (await D.prepare("SELECT y, role FROM uroles WHERE uid=?").bind(u.uid).all()).results;   // 지난해 등급을 바꿔도 그 뒤 해는 그대로 — 다음 해 줄이 없으면 지금 등급을 먼저 적어 둠
    if (!L.some(r => r.y === y + 1)) Q.push(D.prepare("INSERT OR IGNORE INTO uroles(uid,y,role) VALUES(?,?,?)").bind(u.uid, y + 1, roleIn(L, y + 1))); }
  Q.push(D.prepare("INSERT INTO uroles(uid,y,role) VALUES(?,?,?) ON CONFLICT(uid,y) DO UPDATE SET role=excluded.role").bind(u.uid, y, role),
    D.prepare("UPDATE users SET role=COALESCE((SELECT r.role FROM uroles r WHERE r.uid=users.uid AND r.y<=?1 ORDER BY r.y DESC LIMIT 1),'') WHERE uid=?2").bind(Y, u.uid));
  await D.batch(Q); return { ok: true, role, y };
}
// 관리 화면: 사람마다 해별 등급·참석한 모임·책 수록 동의 + 강의록 모임 목록
async function grades(env, a, me) {
  if (!me.admin) throw new E("관리자만 볼 수 있어요"); const D = env.DB, A = admins(env), Y = thisYear();
  const [U, R, G, B, L] = await Promise.all([D.prepare("SELECT u.uid, u.nick, u.email, u.role, (SELECT COUNT(*) FROM posts p WHERE p.uid=u.uid) n FROM users u WHERE u.uid NOT LIKE 'demo-%'").all(),
    D.prepare("SELECT uid, y, role FROM uroles").all(), D.prepare("SELECT uid, k FROM lecgrant").all(), D.prepare("SELECT uid, book FROM agree").all(), D.prepare("SELECT grp, date FROM lectures WHERE hidden='' ORDER BY grp, ord").all()]);
  const meets = []; for (const l of L.results) { const k = lecKey(l), m = meets.find(x => x.k === k); if (m) m.n++; else meets.push({ k, name: String(l.grp || "").replace(/^\d+\s*/, ""), y: lecYear(l), n: 1 }); }
  const ys = [...new Set([2026, Y, ...(kstNow().mo === 12 ? [Y + 1] : []), ...meets.map(m => m.y), ...R.results.map(r => r.y)])].filter(y => y >= 2026 && y <= Y + 1).sort();
  return { y: Y, years: ys, meets, members: U.results.map(u => { const rl = R.results.filter(r => r.uid === u.uid); return { uid: u.uid, nick: String(u.nick || ""), email: String(u.email || ""), role: String(u.role || ""), admin: A.includes(String(u.email || "").toLowerCase()), posts: u.n,
    roles: Object.fromEntries(ys.map(y => [y, roleIn(rl, y)])), own: rl.map(r => r.y), meets: G.results.filter(g => g.uid === u.uid).map(g => g.k), agree: String((B.results.find(b => b.uid === u.uid) || {}).book || "") }; })
    .sort((x, y) => (y.admin - x.admin) || x.nick.localeCompare(y.nick, "ko")) };
}
async function lecGrant(env, a, me) {   // 참석한 모임의 강의록 열어 주기·거두기
  if (!me.admin) throw new E("관리자만 할 수 있어요"); const uid = String(a.uid || ""), k = clean(a.k, 120).trim(); if (!k || !(await env.DB.prepare("SELECT 1 FROM users WHERE uid=?").bind(uid).first())) throw new E("누구의 어느 모임인지 알 수 없어요");
  if (a.on === false) await env.DB.prepare("DELETE FROM lecgrant WHERE uid=? AND k=?").bind(uid, k).run(); else await env.DB.prepare("INSERT OR IGNORE INTO lecgrant(uid,k,at) VALUES(?,?,?)").bind(uid, k, now()).run();
  return { ok: true, on: a.on !== false };
}

// ── 관리자 스튜디오(2026-12-08 팀장님): 앱이 쓰는 동안 2분마다·떠날 때 보낸 쓰임(열기·머문 시간·기능 횟수·시간대)을 계정마다 하루 한 줄로 모음
//    구글 열쇠가 있으면 그 계정(게시판과 같은 메일 지문 uid), 없으면 기기 번호(d-…). 읽기는 관리자만(studio). 글·제목 같은 내용은 받지 않음
const ACT_F = /^[a-z][a-z0-9_]{0,15}$/, DAY = /^\d{4}-\d{2}-\d{2}$/;
const jparse = (s, d) => { try { const o = JSON.parse(s || ""); return o && typeof o === "object" ? o : d; } catch (_) { return d; } };
function cleanMap(o, keyOk, max, cap) { const r = {}; let n = 0; for (const k in (o || {})) { if (n >= max) break; const v = Math.floor(Number(o[k])); if (!keyOk(k) || !(v > 0)) continue; r[k] = Math.min(cap, v); n++; } return r; }
const addMap = (a, b, cap) => { for (const k in b) a[k] = Math.min(cap, (a[k] || 0) + b[k]); return a; };
async function act(env, a, tok, ctx) {
  const dev = String(a.dev || ""); if (!/^[a-z0-9]{8,24}$/.test(dev)) throw new E("기기 번호 모양이 아니에요");
  const day = String(a.d || ""), k = kstNow().key; if (!DAY.test(day) || Math.abs(Date.parse(day) - Date.parse(k)) > 2 * 864e5) throw new E("날짜가 맞지 않아요");
  const me = tok ? await who(env, tok, ctx, a.ts) : null, uid = me ? me.uid : "d-" + dev;
  if (isDemo(uid)) return { ok: true };
  const opens = Math.max(0, Math.min(50, Math.floor(+a.o || 0))), secs = Math.max(0, Math.min(14400, Math.floor(+a.s || 0)));
  const f = cleanMap(a.f, x => ACT_F.test(x), 60, 500), h = cleanMap(a.h, x => /^([01]?\d|2[0-3])$/.test(x), 24, 50);
  const D = env.DB, row = await D.prepare("SELECT f, h FROM uact WHERE uid=? AND day=?").bind(uid, day).first();
  const F = addMap(jparse(row && row.f, {}), f, 5000), Hh = addMap(jparse(row && row.h, {}), h, 200), t = now();
  const acc = await D.prepare("SELECT first, devs FROM uacc WHERE uid=?").bind(uid).first(), devs = jparse(acc && acc.devs, {});
  devs[dev] = { m: clean(a.m, 8), app: clean(a.app, 4), os: clean(a.os, 8), last: day };
  const keep = Object.keys(devs).sort((x, y) => String(devs[y].last).localeCompare(String(devs[x].last))).slice(0, 12), dv = {}; keep.forEach(x => dv[x] = devs[x]);
  await D.batch([
    D.prepare("INSERT INTO uact(uid,day,opens,secs,f,h,last) VALUES(?,?,?,?,?,?,?) ON CONFLICT(uid,day) DO UPDATE SET opens=uact.opens+excluded.opens, secs=MIN(86400,uact.secs+excluded.secs), f=excluded.f, h=excluded.h, last=excluded.last").bind(uid, day, opens, secs, JSON.stringify(F), JSON.stringify(Hh), t),
    D.prepare("INSERT INTO uacc(uid,email,first,last,devs,ver,mode) VALUES(?,?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET email=CASE WHEN excluded.email<>'' THEN excluded.email ELSE uacc.email END, first=MIN(uacc.first,excluded.first), last=excluded.last, devs=excluded.devs, ver=excluded.ver, mode=excluded.mode")
      .bind(uid, me ? me.email : "", acc && acc.first && acc.first < day ? acc.first : day, t, JSON.stringify(dv), clean(a.ver, 12), clean(a.mode, 8))]);
  return { ok: true, who: me ? "g" : "d" };
}
async function studio(env, a, me) {
  if (!me.admin) throw new E("관리자만 볼 수 있어요");
  const days = Math.max(7, Math.min(400, Math.floor(+a.days || 180))), since = new Date(Date.parse(kstNow().key) - (days - 1) * 864e5).toISOString().slice(0, 10), D = env.DB, AD = admins(env);
  const [acc, users, act, posts, cms, rcs, psh, rep, agr] = await Promise.all([
    D.prepare("SELECT * FROM uacc").all(), D.prepare("SELECT uid, email, nick, role, at FROM users WHERE uid NOT LIKE 'demo-%'").all(),
    D.prepare("SELECT uid, day, opens, secs, f, h FROM uact WHERE day>=? ORDER BY day").bind(since).all(),
    D.prepare("SELECT uid, kind, substr(created,1,10) d, hidden, created FROM posts WHERE uid NOT LIKE 'demo-%' AND created>=? ORDER BY created").bind(since).all(),
    D.prepare("SELECT uid, substr(at,1,10) d, at FROM comments WHERE uid NOT LIKE 'demo-%' AND at>=?").bind(since).all(),
    D.prepare("SELECT uid, r, substr(at,1,10) d, at FROM reacts WHERE uid NOT LIKE 'demo-%' AND at>=?").bind(since).all(),
    D.prepare("SELECT m, n, e, substr(at,1,10) d, fail FROM push").all(),   // 알림 켠 기기(누구인지는 모름 — 시각·켠 날만)
    D.prepare("SELECT r.at, r.pid, r.cid, p.hidden ph, c.hidden ch FROM reports r LEFT JOIN posts p ON p.pid=r.pid LEFT JOIN comments c ON c.cid=r.cid WHERE r.at>=? ORDER BY r.id DESC LIMIT 200").bind(since).all(), D.prepare("SELECT uid, book FROM agree").all()]);
  const A = {};
  for (const u of acc.results) A[u.uid] = { uid: u.uid, email: String(u.email || ""), first: String(u.first || ""), last: String(u.last || ""), devs: jparse(u.devs, {}), ver: String(u.ver || ""), mode: String(u.mode || "") };
  for (const u of users.results) { const x = A[u.uid] || (A[u.uid] = { uid: u.uid, email: "", first: "", last: "", devs: {}, ver: "", mode: "" }); x.email = x.email || String(u.email || ""); x.nick = String(u.nick || ""); x.role = String(u.role || ""); x.joined = String(u.at || "").slice(0, 10); }
  for (const g of agr.results) if (A[g.uid]) A[g.uid].agree = String(g.book || "");
  for (const x of Object.values(A)) x.admin = !!x.email && AD.includes(x.email.toLowerCase());
  return { me: me.uid, today: kstNow().key, since, days, accounts: Object.values(A),
    act: act.results.map(r => [r.uid, r.day, r.opens | 0, r.secs | 0, jparse(r.f, {}), jparse(r.h, {})]),
    posts: posts.results.map(p => [p.uid, String(p.kind), String(p.d), p.hidden ? 1 : 0, String(p.created || "")]), comments: cms.results.map(c => [c.uid, String(c.d), String(c.at || "")]), reacts: rcs.results.map(r => [r.uid, String(r.r), String(r.d), String(r.at || "")]),   // 끝 칸 = 시각(스튜디오 집계 시작 시각으로 자르기, 2026-12-09)
    push: psh.results.map(p => [p.m | 0, p.n | 0, p.e | 0, String(p.d || ""), p.fail | 0]),
    reports: rep.results.map(r => [String(r.at || "").slice(0, 10), r.cid ? "c" : "p", (r.cid ? r.ch : r.ph) ? 1 : 0, (r.cid ? r.ch == null : r.ph == null) ? 1 : 0]) };   // [날, 글/댓글, 가렸나, 지워졌나]
}

// 스튜디오 「기록 지우기」(2026-12-10 팀장님 — 다른 계정으로 써 보다 멈춘 것을 지울 수 있게): ok 없이 부르면 무엇이 지워지는지 세어만 줌
// 지우는 것: 회원(별명·메일)·쓰임 기록·게시판 글·댓글·격려. 그 계정만 쓰던 기기의 구글 잇기 전 기록(d-…)도 함께(남겨 두면 「기기」로 다시 나타남). 내 계정·본보기는 지우지 않음
async function wipe(env, a, me) {
  if (!me.admin) throw new E("관리자만 할 수 있어요"); const uid = String(a.uid || ""), D = env.DB;
  if (!/^[\w-]{3,64}$/.test(uid)) throw new E("누구인지 알 수 없어요"); if (uid === me.uid) throw new E("지금 쓰는 내 계정은 지울 수 없어요"); if (isDemo(uid)) throw new E("본보기 원우는 지울 수 없어요");
  const acc = (await D.prepare("SELECT uid, devs FROM uacc").all()).results, mine = acc.find(x => x.uid === uid), other = new Set(acc.filter(x => x.uid !== uid && !x.uid.startsWith("d-")).flatMap(x => Object.keys(jparse(x.devs, {}))));
  const ids = [uid, ...(uid.startsWith("d-") ? [] : Object.keys(jparse(mine && mine.devs, {})).filter(d => !other.has(d)).map(d => "d-" + d))];
  const one = async (q) => ((await D.prepare(q).bind(uid).first()) || {}).n | 0;
  const n = { posts: await one("SELECT COUNT(*) n FROM posts WHERE uid=?"), comments: await one("SELECT COUNT(*) n FROM comments WHERE uid=?"), reacts: await one("SELECT COUNT(*) n FROM reacts WHERE uid=?") };
  if (a.ok !== true) return { n };
  const Q = ["DELETE FROM reacts WHERE pid IN (SELECT pid FROM posts WHERE uid=?)", "DELETE FROM comments WHERE pid IN (SELECT pid FROM posts WHERE uid=?)", "DELETE FROM posts WHERE uid=?", "DELETE FROM comments WHERE uid=?", "DELETE FROM reacts WHERE uid=?", "DELETE FROM users WHERE uid=?", "DELETE FROM uroles WHERE uid=?", "DELETE FROM lecgrant WHERE uid=?", "DELETE FROM agree WHERE uid=?"].map(q => D.prepare(q).bind(uid));
  for (const i of ids) Q.push(D.prepare("DELETE FROM uact WHERE uid=?").bind(i), D.prepare("DELETE FROM uacc WHERE uid=?").bind(i));
  await D.batch(Q); return { gone: true, n };
}

// ── 베타 본보기: 가상 원우 셋(처음 목록을 볼 때 한 번 — 시트에서 옮겨 왔으면 kv demo=seeded 라 넣지 않음)
let SEEDED = false;
async function demoSeed(env) {
  if (SEEDED || !DEMO) return; const k = await env.DB.prepare("SELECT v FROM kv WHERE k='demo'").first(); if (k) { SEEDED = true; return; }
  const D = env.DB, t0 = Date.now(), U = k => "demo-" + k, NK = {}; DEMO.users.forEach(([k, n]) => NK[k] = n);
  const at = (ago, h) => { const d = new Date(t0 + 9 * 36e5 - ago * 864e5).toISOString().slice(0, 10); return { d, iso: new Date(d + "T" + String(h).padStart(2, "0") + ":00:00+09:00").toISOString() }; };
  const Q = [D.prepare("INSERT INTO kv(k,v) VALUES('demo','seeded') ON CONFLICT(k) DO NOTHING")];
  DEMO.users.forEach(([k, n]) => Q.push(D.prepare("INSERT OR IGNORE INTO users(uid,email,nick,at,role) VALUES(?,'',?,?,'')").bind(U(k), n, new Date(t0).toISOString())));
  DEMO.posts.forEach((o, i) => { const t = at(o.ago, o.h); Q.push(D.prepare("INSERT OR IGNORE INTO posts(pid,uid,nick,wid,kind,title,body,date,tag,created,updated,hidden,img) VALUES(?,?,?,?,?,?,?,?,?,?,?,'','')").bind("demop" + i, U(o.u), NK[o.u], "demo" + i, o.kind, o.title || "", o.body, t.d, o.tag || "", t.iso, t.iso)); });
  DEMO.comments.forEach((c, i) => { const t = at(c.ago, c.h); Q.push(D.prepare("INSERT OR IGNORE INTO comments(cid,pid,uid,nick,text,at,hidden) VALUES(?,?,?,?,?,?,'')").bind("democ" + i, "demop" + c.p, U(c.u), NK[c.u], c.text, t.iso)); });
  DEMO.reacts.forEach(([pi, u, r]) => Q.push(D.prepare("INSERT OR IGNORE INTO reacts(pid,uid,r,at) VALUES(?,?,?,?)").bind("demop" + pi, U(u), r, new Date(t0).toISOString())));
  await D.batch(Q); SEEDED = true;
}

// ── 강의록(수신제도후학회 노트) — 누가 무엇을 보는지는 lecPerm(연도별 등급 + 참석한 모임). 글은 관리자가 D1에 직접 넣음(노션에서 옮김), 앱은 읽기만
//    공개 저장소·앱 파일에는 강의록 내용이 없음 — 이 서버가 강의록 하나하나마다 권한을 확인한 뒤에만 내어 줌
const LEC_NO = "강의록은 대사범·정예원우와, 참석한 모임의 초청원우만 볼 수 있어요", LEC_ONE = "이 모임의 강의록은 볼 수 없어요 — 참석한 모임이면 관리자께 알려 주세요";
async function lectures(env, a, me) {
  const P = await lecPerm(env, me); if (!P.any) throw new E(LEC_NO, { lec: false });
  const R = (await env.DB.prepare("SELECT id, grp, ord, title, sub, kind, date, icon, length(body) AS n, updated FROM lectures WHERE hidden='' ORDER BY grp, ord").all()).results, items = R.filter(P.can);
  return { items, role: me.admin ? "관리자" : me.role, all: !!P.all, locked: [...new Set(R.filter(l => !P.can(l)).map(l => String(l.grp || "")))] };   // locked = 볼 수 없는 모임 이름만(제목·내용은 주지 않음)
}
async function lecture(env, a, me) {
  const P = await lecPerm(env, me); if (!P.any) throw new E(LEC_NO, { lec: false });
  const r = await env.DB.prepare("SELECT id, grp, ord, title, sub, kind, date, icon, body, updated FROM lectures WHERE id=? AND hidden=''").bind(clean(a.id, 64)).first();
  if (!r) throw new E("없는 강의록이에요"); if (!P.can(r)) throw new E(LEC_ONE); return r;
}
async function lecImg(env, a, me) {   // 강의록 속 그림 한 장(노션에서 옮김) — 그 강의록의 권한 확인
  const P = await lecPerm(env, me); if (!P.any) throw new E(LEC_NO, { lec: false });
  const l = await env.DB.prepare("SELECT grp, date FROM lectures WHERE id=? AND hidden=''").bind(clean(a.id, 64)).first(); if (!l) throw new E("그림이 없어요"); if (!P.can(l)) throw new E(LEC_ONE);
  const r = await env.DB.prepare("SELECT mime, data FROM lecimgs WHERE lid=? AND n=?").bind(clean(a.id, 64), Number(a.n) | 0).first();
  if (!r) throw new E("그림이 없어요"); return { mime: r.mime, data: r.data };
}

// ── 매거진 「월간 수신」(2027-01-02 팀장님 「강의록을 볼 수 있는 자격을 가진 원우만」) — 글은 D1 mags 에만(공개 저장소·앱 파일에는 없음)
//    자격 = 강의록과 같음(lecPerm().any: 대사범·정예원우·참석한 모임이 있는 초청원우·관리자). 목록도 글도 열 때마다 확인
const MAG_NO = "매거진은 강의록을 볼 수 있는 원우께 열려 있어요";
//    「강의 다시 읽기」 글(lec = 기댄 모임 날짜)은 그 모임의 강의록을 볼 수 있는 원우에게만 — 글·표지 글귀·그 글의 사진과 도해까지 빼고 보냄, locked = 못 보는 모임 날짜만
const magSee = (P, L) => L.filter(x => !(x.lec || []).length || x.lec.every(d => P.can({ date: d })));
function magCut(P, B) {
  const all = B.arts, A = magSee(P, all); B.cover.lines = magSee(P, (B.cover.lines || []).map(l => ({ l, lec: l.slice(2) }))).map(x => x.l.slice(0, 2)); if (A.length === all.length) return B;
  const ids = new Set(A.map(x => x.id)), keep = new Set([B.cover.ph]), svg = new Set();
  const see = v => { if (Array.isArray(v)) v.forEach(see); else if (v && typeof v === "object") { [].concat(v.ph || []).forEach(k => keep.add(k)); if (v.b === "svg") svg.add(v.id); Object.values(v).forEach(see); } }; see(A);
  B.arts = A; B.parts = B.parts.map(p => ({ ...p, n: p.n.filter(i => ids.has(i)) })).filter(p => p.n.length);
  B.photos = Object.fromEntries(Object.entries(B.photos || {}).filter(([k]) => keep.has(k))); B.svg = Object.fromEntries(Object.entries(B.svg || {}).filter(([k]) => svg.has(k)));
  B.locked = [...new Set(all.filter(x => !ids.has(x.id)).flatMap(x => x.lec))]; return B;
}
async function magImg(env, ctx, k) {   // 매거진 그림 한 장(글은 없음) — 주소는 자격을 확인하고 준 글 안에만 들어 있음. 목록 보기는 없음
  const ck = new Request("https://magimg.cache/" + k), cache = caches.default, hit = await cache.match(ck); if (hit) return hit;
  await ensure(env); const r = await env.DB.prepare("SELECT mime, data FROM magimgs WHERE k=?").bind(k).first(); if (!r || !/^image\/(webp|jpeg|png)$/.test(r.mime)) return new Response("", { status: 404 });
  const res = new Response(Uint8Array.from(atob(r.data), c => c.charCodeAt(0)), { headers: { "Content-Type": r.mime, "Cache-Control": "public, max-age=31536000, immutable", "Cross-Origin-Resource-Policy": "cross-origin", "X-Content-Type-Options": "nosniff" } });
  ctx.waitUntil(cache.put(ck, res.clone())); return res;
}
async function mags(env, a, me) {
  const P = await lecPerm(env, me); if (!P.any) throw new E(MAG_NO, { lec: false });
  const R = (await env.DB.prepare("SELECT m, at, head FROM mags WHERE hidden='' ORDER BY m DESC LIMIT 60").all()).results;
  return { items: R.map(r => { let h = {}; try { h = JSON.parse(r.head || "{}"); } catch (_) {} const lecs = h.lecs || []; delete h.lecs;
    if (h.cover && h.cover.lines) h.cover.lines = magSee(P, h.cover.lines.map(l => ({ l, lec: l.slice(2) }))).map(x => x.l.slice(0, 2));
    return { ...h, n: (h.n || 0) - lecs.filter(x => !magSee(P, [{ lec: x }]).length).length, m: r.m, at: r.at }; }) };
}
async function mag(env, a, me) {
  const P = await lecPerm(env, me); if (!P.any) throw new E(MAG_NO, { lec: false });
  const r = await env.DB.prepare("SELECT m, at, body FROM mags WHERE m=? AND hidden=''").bind(clean(a.m, 7)).first();
  if (!r) throw new E("없는 호예요"); return { m: r.m, at: r.at, body: magCut(P, JSON.parse(r.body)) };
}

// ── 배경 음악(2026-12-08 팀장님 「수신록을 열면 배경 음악」): 앱이 <audio crossorigin>으로 조금씩(Range) 받아 감
// 소리 파일은 D1 bgm 표에 512KB씩(BLOB), 크기·조각·종류·판·시작 번호(base)는 kv 'bgm'(1곡)·'bgm2'(2곡, 조각 1000번부터). 공개 저장소에는 두지 않음. 조각은 Cloudflare 캐시에 30일
const BGM_META = new Map();
async function bgmMeta(env, key) {
  const c = BGM_META.get(key); if (c && Date.now() - c.at < 300000) return c.m;
  const r = await env.DB.prepare("SELECT v FROM kv WHERE k=?").bind(key).first();
  const m = r ? JSON.parse(r.v) : null; BGM_META.set(key, { m, at: Date.now() }); return m;
}
async function bgmChunk(env, ctx, meta, k) {
  k += meta.base || 0;
  const ck = new Request("https://bgm.cache/" + meta.v + "/" + k), cache = caches.default;
  const hit = await cache.match(ck); if (hit) return new Uint8Array(await hit.arrayBuffer());
  const r = await env.DB.prepare("SELECT data FROM bgm WHERE n=?").bind(k).first();
  if (!r) return null; const d = r.data;
  const u8 = d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : Uint8Array.from(d);
  ctx.waitUntil(cache.put(ck, new Response(u8, { headers: { "Cache-Control": "max-age=2592000" } })));
  return u8;
}
async function bgm(req, env, ctx, org) {
  const H = { "Access-Control-Allow-Origin": org, "Vary": "Origin", "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges", "Accept-Ranges": "bytes", "X-Robots-Tag": "noindex" };
  if (!rate("bgm:" + (req.headers.get("CF-Connecting-IP") || ""), 240)) return new Response("", { status: 429, headers: H });
  const t = Number(new URL(req.url).searchParams.get("t") || 1) | 0, key = t > 1 && t < 10 ? "bgm" + t : "bgm";
  const meta = await bgmMeta(env, key); if (!meta) return new Response("", { status: 404, headers: H });
  const size = meta.size, C = meta.chunk, m = /bytes=(\d*)-(\d*)/.exec(req.headers.get("Range") || "");
  let s = 0, e = size - 1;
  if (m) { if (m[1] === "") s = Math.max(0, size - Number(m[2] || 0)); else { s = Number(m[1]); if (m[2] !== "") e = Math.min(Number(m[2]), size - 1); } }
  if (!(s >= 0 && s < size && e >= s)) return new Response("", { status: 416, headers: { ...H, "Content-Range": "bytes */" + size } });
  const k = Math.floor(s / C); e = Math.min(e, (k + 1) * C - 1);
  const buf = await bgmChunk(env, ctx, meta, k); if (!buf) return new Response("", { status: 404, headers: H });
  const part = buf.subarray(s - k * C, e - k * C + 1);
  return new Response(req.method === "HEAD" ? null : part, { status: 206, headers: { ...H, "Content-Type": meta.mime || "audio/mp4", "Content-Length": String(part.length), "Content-Range": `bytes ${s}-${e}/${size}`, "Cache-Control": "private, max-age=86400" } });
}
