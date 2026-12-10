// 수신록 이북 리더기 — 파일 알아보기와 글 파일(TXT·MD·HTML·DOCX·HWPX)을 책 모양으로 바꾸기
// EPUB·MOBI·AZW3·FB2·CBZ 는 foliate-js(MIT), PDF 는 pdf.js(Apache-2.0)가 엽니다.
const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const EXT = ["epub", "pdf", "mobi", "azw", "azw3", "prc", "fb2", "fbz", "cbz", "txt", "md", "html", "htm", "xhtml", "docx", "hwpx"];
export const FMT_NAME = { epub: "EPUB", pdf: "PDF", mobi: "MOBI", fb2: "FB2", cbz: "만화(CBZ)", txt: "글", md: "글", html: "웹 글", docx: "워드", hwpx: "한글(HWPX)" };
export const extOf = n => (String(n || "").match(/\.([a-z0-9]{1,6})$/i) || [])[1]?.toLowerCase() || "";
export const baseName = n => String(n || "").replace(/\.(fb2\.zip|[a-z0-9]{1,6})$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim() || "이름 없는 책";
const head = async (f, n = 8) => new Uint8Array(await f.slice(0, n).arrayBuffer());

// 파일 첫 글자들로 무엇인지 알아봄(이름이 틀려도 열리게)
export async function sniff(file) {
  const x = extOf(file.name), b = await head(file, 72), s = String.fromCharCode(...b);
  if (s.startsWith("%PDF-") || (x === "pdf" && s.includes("%PDF-"))) return "pdf";
  if (s.slice(60, 68) === "BOOKMOBI" || ["mobi", "azw", "azw3", "prc"].includes(x)) return "mobi";
  if (b[0] === 0x50 && b[1] === 0x4b) {
    if (x === "cbz") return "cbz"; if (x === "fbz" || /\.fb2\.zip$/i.test(file.name)) return "fb2";
    if (x === "docx") return "docx"; if (x === "hwpx") return "hwpx"; if (x === "epub") return "epub";
    const z = await zip(file), N = new Set(z.names);
    if (N.has("META-INF/container.xml")) return "epub"; if (N.has("word/document.xml")) return "docx"; if (N.has("Contents/section0.xml")) return "hwpx";
    return z.names.length && z.names.filter(n => /\.(jpe?g|png|webp|gif)$/i.test(n)).length > z.names.length / 2 ? "cbz" : "";
  }
  if (b[0] === 0xd0 && b[1] === 0xcf) return x === "hwp" ? "!hwp" : x === "doc" ? "!doc" : "!old";
  if (s.startsWith("HWP Document")) return "!hwp";
  if (x === "fb2" || /<FictionBook/i.test(s)) return "fb2";
  if (["html", "htm", "xhtml"].includes(x)) return "html"; if (x === "md") return "md"; if (x === "txt") return "txt";
  return "";
}
export const REFUSE = {
  "": "이 파일은 책으로 열 수 없는 모양이에요. EPUB·PDF·MOBI·TXT 파일을 넣어 주세요.",
  "!hwp": "한글(HWP) 파일은 바로 열 수 없어요. 한글에서 「PDF로 저장하기」를 한 뒤 그 파일을 넣어 주세요.",
  "!doc": "예전 워드(DOC) 파일은 바로 열 수 없어요. PDF나 DOCX로 저장한 뒤 넣어 주세요.",
  "!old": "예전 문서 파일은 바로 열 수 없어요. PDF로 저장한 뒤 넣어 주세요."
};
async function zip(file) {
  const { configure, ZipReader, BlobReader, TextWriter } = await import("./lib/foliate/vendor/zip.js"); configure({ useWebWorkers: false });
  const r = new ZipReader(new BlobReader(file)), L = await r.getEntries(), m = new Map(L.map(e => [e.filename, e]));
  return { names: [...m.keys()], text: async n => m.has(n) ? m.get(n).getData(new TextWriter()) : "" };
}
// 서점에서 산 책의 잠금(DRM): 글꼴만 감춘 것은 괜찮고, 본문을 잠근 것은 열 수 없음
export async function locked(file) {
  try {
    const z = await zip(file); if (z.names.some(n => /^META-INF\/(rights\.xml|license\.lcpl|sinf\.xml)$/i.test(n))) return true;
    const x = await z.text("META-INF/encryption.xml"); if (!x) return false;
    const A = [...x.matchAll(/EncryptionMethod[^>]*Algorithm="([^"]+)"/g)].map(m => m[1]);
    return A.some(a => !/font|obfuscation|RC$/i.test(a));
  } catch (_) { return false; }
}
// ── 글 파일 → 책 ──
async function readText(file) {
  const b = await file.arrayBuffer(), u = new Uint8Array(b);
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch (_) { return new TextDecoder("euc-kr").decode(b); }
}
const CHAP = /^\s*(?:제\s*\d{1,3}\s*[장부편화회절]|\d{1,3}\s*[장부편화회](?=[\s.:]|$)|chapter\s+\w+|part\s+\w+|프롤로그|에필로그|서문|머리말|들어가며|나가며|맺음말|차례)(?:[\s.:–—-].{0,50})?\s*$/i;
function splitBig(title, blocks, max = 24000) {   // 너무 긴 장은 나눠 빠르게
  const out = []; let cur = [], n = 0;
  for (const b of blocks) { cur.push(b); n += b.length; if (n > max) { out.push(cur); cur = []; n = 0; } } if (cur.length) out.push(cur);
  return out.map((c, i) => ({ title: i ? "" : title, html: c.join("\n") }));
}
function txtSections(t, name) {
  const L = t.replace(/\r\n?/g, "\n").split("\n"), S = [], heads = L.filter(x => CHAP.test(x)).length; let cur = { title: name, blocks: [] };
  const push = () => { if (cur.blocks.length) S.push(...splitBig(cur.title, cur.blocks)); };
  for (const l of L) {
    if (heads >= 2 && CHAP.test(l)) { push(); cur = { title: l.trim(), blocks: [`<h2>${esc(l.trim())}</h2>`] }; continue; }
    cur.blocks.push(l.trim() ? `<p>${esc(l.trim())}</p>` : `<p class="gap"></p>`);
  }
  push(); return S;
}
const mdIn = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|\W)\*(?!\s)(.+?)\*/g, "$1<i>$2</i>").replace(/`([^`]+)`/g, "<code>$1</code>").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
function mdSections(t, name) {
  const S = []; let cur = { title: name, blocks: [] }, list = null; const push = () => { if (cur.blocks.length) S.push(...splitBig(cur.title, cur.blocks)); };
  const endL = () => { if (list) { cur.blocks.push(`<ul>${list.join("")}</ul>`); list = null; } };
  for (const p of t.replace(/\r\n?/g, "\n").split("\n")) {
    const h = p.match(/^(#{1,6})\s+(.*)$/), li = p.match(/^\s*(?:[-*+]|\d+\.)\s+(.*)$/);
    if (h) { endL(); if (h[1].length <= 2) { push(); cur = { title: h[2].trim(), blocks: [] }; } cur.blocks.push(`<h${h[1].length}>${mdIn(h[2])}</h${h[1].length}>`); }
    else if (li) (list = list || []).push(`<li>${mdIn(li[1])}</li>`);
    else if (/^>\s?/.test(p)) { endL(); cur.blocks.push(`<blockquote>${mdIn(p.replace(/^>\s?/, ""))}</blockquote>`); }
    else if (/^\s*([-*_]\s*){3,}$/.test(p)) { endL(); cur.blocks.push("<hr>"); }
    else if (p.trim()) { endL(); cur.blocks.push(`<p>${mdIn(p)}</p>`); } else endL();
  }
  endL(); push(); return S;
}
const kids = (el, ln) => [...el.children].filter(c => c.localName === ln);
async function docxSections(file, name) {
  const x = new DOMParser().parseFromString(await (await zip(file)).text("word/document.xml"), "application/xml"), body = x.getElementsByTagNameNS("*", "body")[0], S = []; if (!body) return [];
  let cur = { title: name, blocks: [] }; const push = () => { if (cur.blocks.length) S.push(...splitBig(cur.title, cur.blocks)); };
  const para = p => [...p.getElementsByTagNameNS("*", "r")].map(r => { const pr = kids(r, "rPr")[0], on = k => { const e = pr && kids(pr, k)[0]; return e && !/^(0|false)$/.test(e.getAttributeNS(e.namespaceURI, "val") || ""); };
    let t = [...r.children].map(c => c.localName === "t" ? esc(c.textContent) : c.localName === "tab" ? " " : c.localName === "br" ? "<br>" : "").join(""); if (on("b")) t = `<b>${t}</b>`; if (on("i")) t = `<i>${t}</i>`; return t; }).join("");
  const walk = el => { for (const n of el.children) {
    if (n.localName === "p") { const st = n.getElementsByTagNameNS("*", "pStyle")[0], v = st ? st.getAttributeNS(st.namespaceURI, "val") || "" : "", m = v.match(/^(?:heading|제목)\s*(\d)?$|^([1-3])$/i), t = para(n);
      if (m && t.trim()) { const lv = +(m[1] || m[2] || 1); if (lv <= 1) { push(); cur = { title: n.textContent.trim(), blocks: [] }; } cur.blocks.push(`<h${Math.min(4, lv + 1)}>${t}</h${Math.min(4, lv + 1)}>`); } else cur.blocks.push(t.trim() ? `<p>${t}</p>` : `<p class="gap"></p>`); }
    else if (n.localName === "tbl") cur.blocks.push(`<table>${kids(n, "tr").map(r => `<tr>${kids(r, "tc").map(c => `<td>${[...c.getElementsByTagNameNS("*", "p")].map(para).join("<br>")}</td>`).join("")}</tr>`).join("")}</table>`);
    else if (n.localName === "sdt") { const c = kids(n, "sdtContent")[0]; if (c) walk(c); } } };
  walk(body); push(); return S;
}
async function hwpxSections(file, name) {
  const z = await zip(file), N = z.names.filter(n => /^Contents\/section\d+\.xml$/i.test(n)).sort((a, b) => a.localeCompare(b, "en", { numeric: true })), S = [];
  for (const n of N) { const x = new DOMParser().parseFromString(await z.text(n), "application/xml");
    const P = [...x.getElementsByTagNameNS("*", "p")].map(p => [...p.getElementsByTagNameNS("*", "t")].filter(t => t.closest("p") === p || (() => { let e = t.parentElement; while (e && e.localName !== "p") e = e.parentElement; return e === p; })()).map(t => esc(t.textContent)).join(""));
    S.push(...splitBig(S.length ? "" : name, P.map(t => t.trim() ? `<p>${t}</p>` : `<p class="gap"></p>`))); }
  return S;
}
async function htmlSections(file, name) { const d = new DOMParser().parseFromString(await readText(file), "text/html"); d.querySelectorAll("script,style,link,iframe,object,embed,noscript,meta,base,form").forEach(e => e.remove());
  return [{ title: (d.title || name).trim(), html: d.body.innerHTML }]; }
// foliate-js 가 읽는 책 모양
export async function textBook(file, fmt) {
  const name = baseName(file.name), S = fmt === "docx" ? await docxSections(file, name) : fmt === "hwpx" ? await hwpxSections(file, name) : fmt === "html" ? await htmlSections(file, name) : fmt === "md" ? mdSections(await readText(file), name) : txtSections(await readText(file), name);
  if (!S.length) throw new Error("글이 들어 있지 않은 파일이에요");
  const page = s => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(s.title || name)}</title><style>body{margin:0}p{margin:0 0 .5em;text-indent:1em}p.gap{height:.6em;margin:0}h1,h2,h3{margin:1.2em 0 .8em;line-height:1.35}blockquote{margin:.8em 1.2em}table{border-collapse:collapse;max-width:100%}td{border:1px solid currentColor;padding:.3em .5em}img{max-width:100%}</style></head><body>${s.html}</body></html>`;
  const urls = new Map();
  return { metadata: { title: name, language: "ko" }, dir: "ltr", toc: S.map((s, i) => s.title ? { label: s.title, href: String(i) } : null).filter(Boolean),
    sections: S.map((s, i) => ({ id: i, linear: "yes", size: s.html.length * 2, load: () => { let u = urls.get(i); if (!u) urls.set(i, u = URL.createObjectURL(new Blob([page(s)], { type: "text/html" }))); return u; }, unload: () => { const u = urls.get(i); if (u) { URL.revokeObjectURL(u); urls.delete(i); } }, createDocument: () => new DOMParser().parseFromString(page(s), "text/html") })),
    resolveHref: h => ({ index: +h, anchor: () => 0 }), splitTOCHref: h => [+h, null], getTOCFragment: d => d.documentElement, getCover: () => null };
}
export const isText = f => ["txt", "md", "html", "docx", "hwpx"].includes(f);
// 글 이름 깨진 것·여러 말 묶음 읽기
export const oneText = x => !x ? "" : typeof x === "string" ? x : Array.isArray(x) ? x.map(oneText).filter(Boolean).join(", ") : x.name ? oneText(x.name) : x.value ? oneText(x.value) : oneText(Object.values(x)[0]);
