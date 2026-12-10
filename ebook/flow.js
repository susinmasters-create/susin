// 글이 흐르는 책(EPUB·MOBI·FB2·글 파일·만화) 보기 — foliate-js 위에
import "./lib/foliate/view.js";
import { Overlayer } from "./lib/foliate/overlayer.js";
import { textBook, isText, oneText } from "./formats.js";

export async function makeFlow(file, fmt) { if (isText(fmt)) return textBook(file, fmt); const { makeBook } = await import("./lib/foliate/view.js");
  const ext = { epub: "epub", mobi: "mobi", fb2: /\.(fbz|fb2\.zip)$/i.test(file.name) ? "fbz" : "fb2", cbz: "cbz" }[fmt]; return makeBook(file.name.toLowerCase().endsWith("." + ext) ? file : new File([file], "book." + ext, { type: file.type })); }
export const flowMeta = b => ({ title: oneText(b.metadata?.title).trim(), author: oneText(b.metadata?.author).trim(), cover: async () => { try { return await b.getCover?.(); } catch (_) { return null; } } });

const FONTS = {
  myeongjo: ['"Nanum Myeongjo","AppleMyungjo","Batang",serif', "family=Nanum+Myeongjo:wght@400;700"],
  batang: ['"Gowun Batang","AppleMyungjo","Batang",serif', "family=Gowun+Batang:wght@400;700"],
  gothic: ['-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif', "family=Noto+Sans+KR:wght@400;700"]
};
export const THEMES = { paper: ["#fbf7ee", "#2b2622"], white: ["#ffffff", "#1d1d1f"], sepia: ["#f1e4c9", "#4b3a28"], green: ["#e3ecdc", "#2c3529"], night: ["#191a1d", "#c9c5bd"] };
export const HL = { y: "#f2c94c", g: "#7fc28a", b: "#78aee8", p: "#f0909f" };
function css(p) {
  const [bg, ink] = THEMES[p.theme] || THEMES.paper, f = FONTS[p.font], dark = p.theme === "night";
  return `${f ? `@import url("https://fonts.googleapis.com/css2?${f[1]}&display=swap");` : ""}
@namespace epub "http://www.idpf.org/2007/ops";
html{color-scheme:${dark ? "dark" : "light"};background:${bg}!important;color:${ink};font-size:${p.fs}px!important;-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{word-break:keep-all;overflow-wrap:anywhere;background:transparent!important;color:${ink}!important;font-size:1rem!important;margin:0!important}
${dark ? `body *:not(img):not(svg):not(svg *){color:${ink}!important;background-color:transparent!important;border-color:color-mix(in srgb,${ink} 35%,transparent)!important}a:any-link{color:#9dc1f0!important}img{filter:brightness(.88)}` : ""}
${f ? `body,body *:not(code):not(pre):not(svg *){font-family:${f[0]}!important}` : ""}
p,li,dd,blockquote,div{line-height:${p.lh}!important}
p{${p.just && !p.narrow ? "text-align:justify;" : ""}overflow-wrap:anywhere;widows:2;orphans:2}
h1,h2,h3,h4,h5{break-after:avoid;overflow-wrap:anywhere}
img,svg,video{max-width:100%!important;max-height:100%;object-fit:contain}
pre,table{white-space:pre-wrap;max-width:100%}
::selection{background:color-mix(in srgb,#5b8fd6 38%,transparent)}
a{touch-action:manipulation}`;
}
export class FlowView {
  constructor(host, cb) { this.host = host; this.cb = cb; this.notes = new Map(); this.annHit = 0; this.jumpAt = 0; }
  async open(file, fmt, pos, pct, prefs) {
    this.book = await makeFlow(file, fmt); this.prefs = prefs;
    const v = this.v = document.createElement("foliate-view"); v.style.cssText = "display:block;width:100%;height:100%"; this.host.append(v);
    v.addEventListener("load", e => this.#load(e.detail));
    v.addEventListener("relocate", e => this.#relocate(e.detail));
    v.addEventListener("create-overlay", () => { for (const n of this.notes.values()) this.#draw(n); });
    v.addEventListener("draw-annotation", e => { const { draw, annotation } = e.detail; draw(Overlayer.highlight, { color: HL[annotation.color] || HL.y }); });
    v.addEventListener("show-annotation", e => { const id = [...this.notes.values()].find(n => n.v === e.detail.value)?.id; if (id) { this.annHit = Date.now(); this.cb.note(id, this.#rectOf(e.detail.range)); } });
    v.addEventListener("external-link", e => { e.preventDefault(); this.cb.link(e.detail.href_ || e.detail.href || ""); });
    v.addEventListener("link", () => { this.jumpAt = Date.now(); this.cb.jumped(); });
    // 글 바깥 여백(책 테두리)을 눌러도·굴려도 넘어가게 — 글 안쪽(iframe)은 #load 가 맡음
    v.addEventListener("click", e => this.cb.tap(e.clientX, e.clientY)); v.addEventListener("wheel", e => this.wheel(e), { passive: true });
    await v.open(this.book); this.fixed = v.isFixedLayout; this.apply(prefs);
    if (!this.fixed) v.renderer.setAttribute("animated", "");
    let ok = false; this.jumpAt = Date.now();
    if (pos) { try { const r = v.resolveNavigation(pos); if (r && r.index != null) { await v.init({ lastLocation: pos }); ok = true; } } catch (_) {} }
    if (!ok) { if (pct > 0.5) { try { await v.goToFraction(pct / 100); ok = true; } catch (_) {} } if (!ok) await v.init({}); }
    this.ro = new ResizeObserver(() => { clearTimeout(this.rt); this.rt = setTimeout(() => this.apply(this.prefs), 120); }); this.ro.observe(this.host);
    const t = []; const walk = (L, d) => { for (const x of L || []) { t.push({ label: oneText(x.label).trim() || "·", target: x.href, depth: d }); walk(x.subitems, d + 1); } }; walk(this.book.toc, 0); this.toc = t;
  }
  get wide() { return this.host.clientWidth >= 760 && this.host.clientWidth > this.host.clientHeight * .95; }
  get two() { return this.prefs.flow !== "scroll" && this.wide; }
  apply(p) { this.prefs = p; const r = this.v?.renderer; if (!r) return; const W = this.host.clientWidth;
    if (!this.fixed) {
      const two = this.two, m = W < 600 ? 34 : 46;
      const put = (k, x) => { if (r.getAttribute(k) !== String(x)) r.setAttribute(k, x); };
      put("flow", p.flow === "scroll" ? "scrolled" : "paginated"); put("gap", (W < 600 ? 10 : { s: 5, m: 8, l: 12 }[p.mg] || 8) + "%"); put("margin", m + "px"); put("max-column-count", two ? 2 : 1);
      put("max-block-size", "2000px"); put("max-inline-size", (p.flow === "scroll" ? ({ s: 860, m: 720, l: 600 }[p.mg] || 720) : two ? Math.max(360, Math.ceil(W / 2)) : W < 760 ? W : 720) + "px");
      r.setStyles?.(css({ ...p, narrow: W < 600 }));
      matchMedia("(prefers-reduced-motion:reduce)").matches ? r.removeAttribute("animated") : r.setAttribute("animated", "");
    }
    this.host.classList.toggle("two", !this.fixed && this.two); }
  #frame(doc) { const f = doc.defaultView?.frameElement; if (!f) return { x: 0, y: 0, k: 1 }; const r = f.getBoundingClientRect(); return { x: r.left, y: r.top, k: f.clientWidth ? r.width / f.clientWidth : 1 }; }
  #rectOf(range) { const f = this.#frame(range.startContainer.ownerDocument), hr = this.host.getBoundingClientRect(); const L = [...range.getClientRects()].map(r => ({ l: f.x + r.left * f.k, t: f.y + r.top * f.k, r: f.x + r.right * f.k, b: f.y + r.bottom * f.k })).filter(r => r.r > r.l && r.r > hr.left && r.l < hr.right && r.b > hr.top && r.t < hr.bottom);
    return L.length ? { l: Math.min(...L.map(x => x.l)), t: Math.min(...L.map(x => x.t)), r: Math.max(...L.map(x => x.r)), b: Math.max(...L.map(x => x.b)) } : null; }
  #load({ doc, index }) {
    const sel = () => { const s = doc.getSelection?.(); if (!s || s.isCollapsed || !s.rangeCount || !s.toString().trim()) return this.cb.sel(null);
      const range = s.getRangeAt(0); let v = ""; try { v = this.v.getCFI(index, range); } catch (_) {} this.cb.sel({ text: s.toString().replace(/\s+/g, " ").trim(), v, rect: this.#rectOf(range), ch: this.last?.ch || "" }); };
    let st; doc.addEventListener("selectionchange", () => { clearTimeout(st); st = setTimeout(sel, 260); });
    doc.addEventListener("click", e => { if (e.target.closest?.("a[href]")) return; const s = doc.getSelection?.(); if (s && !s.isCollapsed) return; const f = this.#frame(doc), x = f.x + e.clientX * f.k, y = f.y + e.clientY * f.k;
      setTimeout(() => { if (Date.now() - this.annHit > 120) this.cb.tap(x, y); }, 0); });
    doc.addEventListener("keydown", e => this.cb.key(e)); doc.addEventListener("wheel", e => this.wheel(e), { passive: true });
    for (const k of ["dragover", "dragenter", "dragleave", "drop"]) doc.addEventListener(k, e => this.cb.drag(e)); doc.addEventListener("paste", e => this.cb.paste(e));
    doc.addEventListener("pointerdown", () => this.cb.down());
  }
  wheel(e) { if (this.prefs.flow === "scroll" && !this.fixed) { if (Math.abs(e.deltaY) < 4) return; const r = this.v.renderer, dir = e.deltaY > 0 ? 1 : -1, end = dir > 0 ? r.viewSize - r.end < 3 : r.start < 3; if (!end) { this.wn = 0; return; } this.wn = (this.wn || 0) + 1; if (this.wn > 10 && Date.now() - (this.wt || 0) > 900) { this.wn = 0; this.wt = Date.now(); dir > 0 ? this.next() : this.prev(); } return; }
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; if (Math.abs(d) < 12 || Date.now() - (this.wt || 0) < 480) return; this.wt = Date.now(); d > 0 ? this.next() : this.prev(); }
  #relocate(d) { const jump = Date.now() - this.jumpAt < 900; const ch = d.tocItem ? oneText(d.tocItem.label).trim() : ""; const r = this.v.renderer;
    const end = !this.fixed ? (r.scrolled ? r.viewSize - r.end < 3 && this.#lastSec() : !!r.atEnd) : (d.fraction || 0) > .995;
    this.last = { pos: d.cfi, pct: Math.max(0, Math.min(100, end ? 100 : (d.fraction || 0) * 100)), ch, min: d.time ? d.time.section : 0, left: d.time ? d.time.total : 0, jump, end, loc: d.location ? [d.location.current + 1, d.location.total] : null, secEnd: !this.fixed && r.scrolled && r.viewSize - r.end < 60 && !this.#lastSec() };
    this.cb.pos(this.last); }
  #lastSec() { const i = this.v.renderer.getContents?.()[0]?.index; return i != null && !this.book.sections.slice(i + 1).some(s => s.linear !== "no"); }
  next() { this.cb.sel(null); return this.v.next(); }
  prev() { this.cb.sel(null); return this.v.prev(); }
  async go(t) { this.jumpAt = Date.now(); await this.v.goTo(t); this.jumpAt = Date.now(); }
  async frac(f) { this.jumpAt = Date.now(); await this.v.goToFraction(Math.max(0, Math.min(.9999, f))); this.jumpAt = Date.now(); }
  clearSel() { try { this.v.deselect(); } catch (_) {} }
  here() { return this.last?.pos || ""; }
  hereText() { try { return String(this.v.lastLocation?.range || "").replace(/\s+/g, " ").trim().slice(0, 60); } catch (_) { return ""; } }
  #draw(n) { if (n.v) this.v.addAnnotation({ value: n.v, color: n.c }).catch(() => {}); }
  setNotes(L) { const N = new Map(L.map(n => [n.id, n])); for (const [id, o] of this.notes) { const n = N.get(id); if (!n || n.c !== o.c || n.v !== o.v) { this.v.deleteAnnotation({ value: o.v }).catch(() => {}); } } const old = this.notes; this.notes = N; for (const n of N.values()) { const o = old.get(n.id); if (!o || o.c !== n.c) this.#draw(n); } }
  async search(q, hit, alive) { for await (const r of this.v.search({ query: q })) { if (!alive()) return; if (r === "done") break; if (r.subitems) for (const x of r.subitems) hit({ target: x.cfi, ch: r.label || "", pre: x.excerpt?.pre || "", m: x.excerpt?.match || q, post: x.excerpt?.post || "" }); else if (r.progress != null) hit({ progress: r.progress }); } }
  searchEnd() { try { this.v.clearSearch(); } catch (_) {} }
  destroy() { try { this.ro?.disconnect(); } catch (_) {} try { this.v.close(); } catch (_) {} this.v?.remove(); try { this.book?.destroy?.(); } catch (_) {} this.host.classList.remove("two"); }
}
