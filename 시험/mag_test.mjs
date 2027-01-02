// 매거진 권한 시험 — node 시험/mag_test.mjs  (node 24: node:sqlite). 일꾼 코드의 mags·mag 를 그대로 불러 씀
import fs from "fs"; import os from "os"; import path from "path"; import { DatabaseSync } from "node:sqlite"; import { pathToFileURL } from "url";
const H = path.join(import.meta.dirname, "..", "server", "cloudflare"), T = fs.mkdtempSync(path.join(os.tmpdir(), "mag-")), F = path.join(T, "w.mjs");
fs.writeFileSync(F, fs.readFileSync(path.join(H, "worker.src.js"), "utf8") + "\nexport { mags, mag, lecPerm };\n"); const W = await import(pathToFileURL(F)); fs.rmSync(T, { recursive: true });
const db = new DatabaseSync(":memory:"); db.exec(fs.readFileSync(path.join(H, "schema.sql"), "utf8"));
const env = { DB: { prepare(s) { const st = db.prepare(s); let p = []; const o = { bind(...a) { p = a; return o; }, async all() { return { results: st.all(...p) }; }, async first() { return st.get(...p) ?? null; }, async run() { return st.run(...p); } }; return o; } } };
const A = [{ id: "a", sec: "open", ph: "p1", b: [] }, { id: "l1", sec: "lec", lec: ["2026.12.06"], t: "비밀제목", ph: "p2", b: ["비밀글", { b: "gal", ph: ["p3"] }, { b: "svg", id: "s1" }] }, { id: "x", sec: "soc", ph: "p4", b: [{ b: "cards", it: [{ ph: "p5" }] }, { b: "svg", id: "s2" }] }];
const cover = { ph: "p0", t: "표지", lines: [["비밀글귀", "l1", "2026.12.06"], ["세상", "x"]] }, P = Object.fromEntries(["p0", "p1", "p2", "p3", "p4", "p5"].map(k => [k, { u: k }]));
const body = { m: "2027-01", cover, parts: [{ t: "강의", n: ["l1"] }, { t: "그밖", n: ["a", "x"] }], arts: A, photos: P, svg: { s1: "비밀그림", s2: "g" } };
db.prepare("INSERT INTO mags(m,at,head,body) VALUES(?,?,?,?)").run("2027-01", "x", JSON.stringify({ n: 3, lecs: [["2026.12.06"]], cover }), JSON.stringify(body));
db.prepare("INSERT INTO mags(m,at,head,body,hidden) VALUES('2027-02','x','{}','{}','1')").run();
db.exec("INSERT INTO lecgrant(uid,k) VALUES('g1','2026.12.06'),('g2','2026.10.11')"); db.exec("INSERT INTO uroles(uid,y,role) VALUES('j',2026,'정예원우')");
let bad = 0; const ok = (n, c) => { console.log(c ? "✓" : "✗", n); if (!c) bad++; }, U = (uid, role, o = {}) => ({ uid, nick: uid, role, ...o });
const no = async (n, me) => { for (const f of ["mags", "mag"]) { let e; try { await W[f](env, { m: "2027-01" }, me); } catch (x) { e = x; } ok(`${n}: ${f} 거절`, !!e); } };
await no("로그인 안 함", null); await no("등급 없음", U("z", "")); await no("참석한 모임 없는 초청원우", U("z", "초청원우"));
for (const [n, me] of [["관리자", U("ad", "", { admin: true })], ["대사범", U("d", "대사범")], ["정예원우", U("j", "정예원우")], ["그 모임에 온 초청원우", U("g1", "초청원우")]]) {
  const L = await W.mags(env, {}, me), M = await W.mag(env, { m: "2027-01" }, me); ok(`${n}: 세 편 모두`, M.body.arts.length === 3 && L.items[0].n === 3 && !M.body.locked && L.items[0].cover.lines.length === 2); ok(`${n}: 감춘 호는 안 보임`, L.items.length === 1); }
const g2 = U("g2", "초청원우"), L = await W.mags(env, {}, g2), M = await W.mag(env, { m: "2027-01" }, g2);
ok("다른 모임에 온 초청원우: 강의 글이 아예 안 감", !/비밀|"p2"|"p3"/.test(JSON.stringify([L, M]))); ok("그래도 나머지는 온전", M.body.arts.length === 2 && M.body.parts.length === 1 && M.body.photos.p0 && M.body.photos.p5 && M.body.svg.s2 && L.items[0].n === 2); ok("못 보는 모임 날짜만", JSON.stringify(M.body.locked) === '["2026.12.06"]');
console.log(bad ? `실패 ${bad}` : "모두 통과"); process.exit(bad ? 1 : 0);
