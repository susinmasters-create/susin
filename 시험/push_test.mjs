// 알림 암호화(RFC 8291) 왕복 시험: 일꾼의 pushEncrypt 로 감싼 것을 받는 기기 쪽 방법으로 풀어 봄 · VAPID 서명도 검증
import fs from "fs";
const src = fs.readFileSync(process.argv[2], "utf8");
const a = src.indexOf("const APP_URL"), b = src.indexOf("async function pushSend");
const kv = {};
const env = { DB: { prepare: sql => ({ bind: v => ({ run: async () => { if (/INSERT INTO kv/.test(sql)) kv.vapid ??= v; } }), first: async () => kv.vapid ? { v: kv.vapid } : null }) } };
const mod = new Function("env", src.slice(a, b) + "; return { pushEncrypt, vapidAuth, b64u, b64d, cat, te, hkdf, vapid };")(env);
const { pushEncrypt, vapidAuth, b64u, b64d, cat, te, hkdf } = mod;
const S = crypto.subtle;
// 받는 기기
const ua = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const uaPub = new Uint8Array(await S.exportKey("raw", ua.publicKey)), auth = crypto.getRandomValues(new Uint8Array(16));
const msg = JSON.stringify({ slot: "m", title: "살아있음에 감사합니다 🙏", body: "나를 살리는 오늘의 문장\n한 줄", url: "https://x/" });
const body = await pushEncrypt(b64u(uaPub), b64u(auth), msg);
// 풀기
const salt = body.slice(0, 16), rs = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0), idlen = body[20], as = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
const asKey = await S.importKey("raw", as, { name: "ECDH", namedCurve: "P-256" }, false, []);
const secret = new Uint8Array(await S.deriveBits({ name: "ECDH", public: asKey }, ua.privateKey, 256));
const ikm = await hkdf(auth, secret, cat(te("WebPush: info\0"), uaPub, as), 32);
const cek = await hkdf(salt, ikm, te("Content-Encoding: aes128gcm\0"), 16), nonce = await hkdf(salt, ikm, te("Content-Encoding: nonce\0"), 12);
const pt = new Uint8Array(await S.decrypt({ name: "AES-GCM", iv: nonce }, await S.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), ct));
const out = new TextDecoder().decode(pt.slice(0, pt.lastIndexOf(2)));
if (rs !== 4096 || idlen !== 65 || out !== msg || pt[pt.length - 1] !== 2) { console.log("✗ 암호화 왕복 실패", { rs, idlen, out }); process.exit(1); }
console.log("✓ 암호화 왕복", out.length, "자");
// VAPID
const h = await vapidAuth(env, "https://fcm.googleapis.com/fcm/send/abc");
const m = h.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/); if (!m) { console.log("✗ VAPID 모양"); process.exit(1); }
const claims = JSON.parse(new TextDecoder().decode(b64d(m[2])));
const pk = await S.importKey("raw", b64d(m[4]), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
const ok = await S.verify({ name: "ECDSA", hash: "SHA-256" }, pk, b64d(m[3]), te(m[1] + "." + m[2]));
if (!ok || claims.aud !== "https://fcm.googleapis.com" || b64d(m[3]).length !== 64) { console.log("✗ VAPID 서명", claims); process.exit(1); }
console.log("✓ VAPID 서명·aud·sub", claims.sub);
