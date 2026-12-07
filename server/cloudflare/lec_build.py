# 강의록(수신제도후학회 노트) — 노션 원문(.md, 노션식 표시) → 앱용 안전한 HTML 조각 + D1 넣기 문장
# 쓰는 법: python3 lec_build.py <노트 폴더> > <저장소 밖>/lec_rows.json
#   노트 폴더의 파일: NN_<노션id>.md (하위 페이지는 NN_<부모id>__<자식id>.md), 첫 줄 "TITLE: …", 둘째 줄 "ICON: …", 빈 줄, 그 뒤 노션 본문
# 이 파일엔 강의 내용이 없음(내용은 D1에만 — 대사범·원우 등급만 읽음). 앱은 허용한 태그·class(lx-…)만 남겨 보임(lecSafe)
import sys, os, re, json, html, datetime

MEET = {1: "2026.04.12", 2: "2026.06.14", 3: "2026.08.23", 4: "2026.10.11", 5: "2026.12.06"}
TEACHER = ""   # 강의하신 분 이름은 공개 저장소에 두지 않음 — 노트 폴더의 _teacher.txt 에서 읽음(main)
COLORS = {"gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"}
# 강의록끼리 잇기(2026-12-08 팀장님 「링크는 노션이 아니라 게시판에 올라간 내용끼리」): 노션 멘션·링크가 가리키는 페이지가
# 이번에 올리는 강의록이면 <span class="lx-ref" data-lec="그 강의록 id"> — 앱이 눌렀을 때 그 강의록을 엶. 강의록이 아니면 이동 없는 글자
LEC_IDS = {}   # 강의록 id → 제목(멘션에 글자가 없을 때 씀)
HEX = re.compile(r"([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})")
def ref_open(url, text=""):
    url = url or ""; m = HEX.search(url); pid = "".join(m.groups()) if m else ""
    if pid in LEC_IDS: return f'<span class="lx-ref" data-lec="{pid}">', (text or LEC_IDS[pid])
    g = re.search(r"제\s*(\d)\s*차\s*모임", text or "")
    if pid and g: return f'<span class="lx-ref" data-grp="{int(g.group(1)):02d}">', text   # 모임 페이지 → 강의록 목록의 그 모임
    if re.match(r"^https://[^\s\"<>]+$", url) and not re.search(r"notion\.(so|com)|notion\.site", url):
        return f'<a class="lx-ext" href="{html.escape(url)}">', text   # 바깥 기사·자료 → 새 창
    return '<span class="lx-ref lx-off">', text
MDLINK = re.compile(r"(?<!\\)\[([^\]\n]*)\]\((?:<([^>\n]+)>|([^)\s]+))\)")

def unesc(s):   # 노션의 \~ \_ \* \[ 같은 글자 지킴 표시 풀기
    return re.sub(r"\\([\\`*_{}\[\]()#+\-.!~|<>])", r"\1", s)

TOK = re.compile(r'(<b>|</b>|<strong>|</strong>|<i>|</i>|<em>|</em>|<u>|</u>|<s>|</s>|<br\s*/?>|<span color="[a-z_]+">|</span>|<mention[a-z-]*(?:\s[^>]*)?/>|<mention[a-z-]*(?:\s[^>]*)?>|</mention[a-z-]*>|<lxlink [^>]*>|</lxlink>|<code>|</code>|\*\*|`)')
def inline(s):
    s = MDLINK.sub(lambda m: f'<lxlink url="{html.escape(m.group(2) or m.group(3))}">{m.group(1)}</lxlink>', s)   # [글](주소) → 이음 표시(unesc 전에)
    s = unesc(s)
    out, bold, code = [], False, False
    CLOSE = []
    for t in TOK.split(s):
        if not t: continue
        if t in ("<b>", "<strong>"): out.append("<b>")
        elif t in ("</b>", "</strong>"): out.append("</b>")
        elif t in ("<i>", "<em>"): out.append("<i>")
        elif t in ("</i>", "</em>"): out.append("</i>")
        elif t in ("<u>", "</u>", "<s>", "</s>"): out.append(t)
        elif t.startswith("<br"): out.append("<br>")
        elif t.startswith("<span color="):
            c = re.search(r'"([a-z_]+)"', t).group(1); base = c.replace("_background", "")
            out.append(f'<span class="lx-t-{base}{"-bg" if "background" in c else ""}">' if base in COLORS else "<span>")
        elif t == "</span>": out.append("</span>")
        elif re.match(r"<mention-(date|user|reminder)", t):   # 날짜·사람 멘션은 글자만
            d = re.search(r'(?:start|name)="([^"]*)"', t); out.append(html.escape(d.group(1) if d else "", quote=False) if t.endswith("/>") else "<span>")
        elif t.startswith("<mention") or t.startswith("<lxlink"):
            u = re.search(r'url="([^"]*)"', t); uu = html.unescape(u.group(1)) if u else ""
            k = s.find(">", s.find(t)) + 1; nxt = s[k:k + 120].split("</")[0]   # 멘션 안 글자(모임 번호 읽기용)
            op, tx = ref_open(uu, "" if t.endswith("/>") else nxt)
            CLOSE.append("</a>" if op.startswith("<a") else "</span>")
            if t.endswith("/>"): out.append(op + html.escape(tx or "", quote=False) + CLOSE.pop())   # 글자 없는 멘션 = 강의록 제목
            else: out.append(op)
        elif t.startswith("</mention") or t == "</lxlink>": out.append(CLOSE.pop() if CLOSE else "</span>")
        elif t == "<code>": out.append("<code>")
        elif t == "</code>": out.append("</code>")
        elif t == "**": out.append("</b>" if bold else "<b>"); bold = not bold
        elif t == "`": out.append("</code>" if code else "<code>"); code = not code
        else: out.append(html.escape(t, quote=False))
    if bold: out.append("</b>")
    if code: out.append("</code>")
    return "".join(out)

LI = re.compile(r"^(\s*)([-*]|\d+[.)])\s+(.*)$")

def blocks(lines, imgs):
    o, i, para = [], 0, []
    def flush():
        if para: o.append("<p>" + "<br>".join(inline(x) for x in para) + "</p>"); para.clear()
    def until(tag, j):   # 같은 깊이의 닫는 태그까지
        d = 0
        for k in range(j, len(lines)):
            t = lines[k].strip()
            if re.match("<" + tag + r"[\s>]", t) and not t.endswith("/>"): d += 1
            if t.startswith("</" + tag + ">"):
                d -= 1
                if d == 0: return k
        return len(lines) - 1
    while i < len(lines):
        raw = lines[i]; t = raw.strip()
        if not t: flush(); i += 1; continue
        m = re.match(r'<callout(?: icon="([^"]*)")?(?: color="([a-z_]+)")?', t)
        if m:
            flush(); e = until("callout", i); col = (m.group(2) or "gray_bg").replace("_bg", "")
            inner = blocks(lines[i + 1:e], imgs)
            o.append(f'<aside class="lx-callout lx-c-{col if col in COLORS else "gray"}">' + (f'<span class="lx-ico">{html.escape(m.group(1))}</span>' if m.group(1) else "") + f'<div class="lx-cin">{inner}</div></aside>')
            i = e + 1; continue
        if re.match(r"<table[\s>]", t):
            flush(); e = until("table", i); hdr = 'header-row="true"' in t
            rows, cur, cell = [], None, None
            for x in lines[i + 1:e]:
                y = x.strip()
                if y.startswith("<tr"): cur = []
                elif y == "</tr>": rows.append(cur); cur = None
                elif y.startswith("<td"): cell = []
                elif y == "</td>": cur.append("<br>".join(inline(z) for z in cell if z.strip())); cell = None
                elif cell is not None: cell.append(y)
            o.append(table(rows, hdr)); i = e + 1; continue
        if t.startswith("|"):
            flush(); T = []
            while i < len(lines) and lines[i].strip().startswith("|"): T.append(lines[i].strip()); i += 1
            rows = [[inline(c.strip()) for c in re.split(r"(?<!\\)\|", r.strip("|"))] for r in T if not re.match(r"^\|[\s:|-]+\|$", r)]
            o.append(table(rows, len(T) > 1 and re.match(r"^\|[\s:|-]+\|$", T[1]) is not None)); continue
        if re.match(r"<image[\s>]", t):
            flush(); e = i if "</image>" in t else until("image", i)
            src = re.search(r'source="([^"]*)"', t); cap = " ".join(x.strip() for x in lines[i + 1:e] if x.strip()) if e > i else ""
            n = len(imgs); imgs.append({"src": src.group(1) if src else "", "cap": unesc(cap)})
            o.append(f'<figure class="lx-fig lx-img-{n}"><span class="lx-ph">그림</span>' + (f"<figcaption>{inline(cap)}</figcaption>" if cap else "") + "</figure>")
            i = e + 1; continue
        pg = re.match(r'<page url="([^"]*)"', t)
        if pg:
            flush(); e = i if "</page>" in t else until("page", i)
            ttl = " ".join(x.strip() for x in lines[i + 1:e] if x.strip()) if e > i else re.sub(r"<[^>]+>", "", t)
            op, tx = ref_open(pg.group(1), unesc(ttl))
            if 'data-lec="' in op: o.append(f'<p class="lx-sub">{op}{html.escape(tx, quote=False)}</span></p>')
            i = e + 1; continue
        if t.startswith(("<file", "<pdf", "<video", "<audio", "<embed", "<page ", "<page>")):
            flush(); tag = re.match(r"<([a-z]+)", t).group(1)
            i = (i if t.endswith("/>") or f"</{tag}>" in t else until(tag, i)) + 1; continue
        if t.startswith(("<table-of-contents", "<p />", "<p/>", "<empty-block")): flush(); i += 1; continue
        if re.match(r"^-{3,}$", t): flush(); o.append("<hr>"); i += 1; continue
        h = re.match(r"^(#{1,4})\s+(.*)$", t)
        if h: flush(); lv = {1: 2, 2: 2, 3: 3, 4: 4}[len(h.group(1))]; o.append(f"<h{lv}>{inline(h.group(2))}</h{lv}>"); i += 1; continue
        if t.startswith(">"):
            flush(); Q = []
            while i < len(lines) and lines[i].strip().startswith(">"): Q.append(re.sub(r"^>\s?", "", lines[i].strip())); i += 1
            o.append("<blockquote>" + "<br>".join(inline(x) for x in Q if x) + "</blockquote>"); continue
        if LI.match(raw):
            flush(); L = []
            while i < len(lines) and (LI.match(lines[i]) or (lines[i].startswith("  ") and lines[i].strip() and L)):
                L.append(lines[i]); i += 1
            o.append(lists(L)); continue
        para.append(t); i += 1
    flush()
    return "".join(o)

def table(rows, hdr):
    if not rows: return ""
    w = max(len(r) for r in rows); s = '<div class="lx-tw"><table>'
    for k, r in enumerate(rows):
        tag = "th" if hdr and k == 0 else "td"
        s += "<tr>" + "".join(f"<{tag}>{c}</{tag}>" for c in r + [""] * (w - len(r))) + "</tr>"
    return s + "</table></div>"

def lists(L):
    items = []   # (깊이, ol?, 글)
    for x in L:
        m = LI.match(x)
        if m: items.append([len(m.group(1).replace("\t", "  ")) // 2, m.group(2)[0].isdigit(), m.group(3)])
        elif items: items[-1][2] += "<br>" + x.strip()
    out, stack = [], []
    for d, ol, txt in items:
        while stack and stack[-1][0] > d: out.append(f"</li></{stack.pop()[1]}>")
        if not stack or stack[-1][0] < d:
            tg = "ol" if ol else "ul"; out.append(f"<{tg}>"); stack.append((d, tg))
        else: out.append("</li>")
        out.append("<li>" + (inline(txt) if "<br>" not in txt else "<br>".join(inline(z) for z in txt.split("<br>"))))
    while stack: out.append(f"</li></{stack.pop()[1]}>")
    return "".join(out).replace("<ul></li>", "<ul>").replace("<ol></li>", "<ol>")

def meta(title, seq, child):
    m = re.match(r"^(\d)차모임\s*-\s*(.*)$", title)
    no = int(m.group(1)) if m else 0; rest = m.group(2) if m else title
    kind, _, body = rest.partition(" / ")
    if not body: kind, body = "노트", rest
    a, _, b = body.partition(" — ")
    if re.search(r"(원우|대사범|사범)$", a.strip()): who, ti, sub = a.strip(), b.strip() or a.strip(), ""
    else: who, ti, sub = (TEACHER if re.search(r"강|총평|질의|보충", kind) else ""), a.strip(), b.strip()
    return {"grp": f"{no:02d} 제{no}차 모임 · {MEET.get(no, '')}", "kind": kind.strip(), "title": ti, "sub": " · ".join(x for x in (who, sub) if x), "date": MEET.get(no, "")}

def main(folder):
    global TEACHER
    tp = os.path.join(folder, "_teacher.txt")
    if os.path.exists(tp): TEACHER = open(tp, encoding="utf-8").read().strip()
    rows, report = [], []
    files = sorted(f for f in os.listdir(folder) if re.match(r"^\d\d_[0-9a-f]{32}(__[0-9a-f]{32})*\.md$", f))
    for f in files:   # 먼저 강의록 id·제목을 다 모음(앞 노트가 뒤 노트를 가리켜도 이어지게)
        t0 = open(os.path.join(folder, f), encoding="utf-8").readline().removeprefix("TITLE:").strip()
        LEC_IDS[f[:-3].split("__")[-1].split("_")[-1]] = meta(t0, 0, False)["title"] or t0
    links = {"in": 0, "out": 0}
    for k, f in enumerate(files):
        txt = open(os.path.join(folder, f), encoding="utf-8").read().split("\n")
        title = txt[0].removeprefix("TITLE:").strip(); icon = txt[1].removeprefix("ICON:").strip() if len(txt) > 1 else ""
        imgs = []; body = blocks(txt[3:], imgs)
        pid = f[:-3].split("__")[-1].split("_")[-1]; seq = int(f[:2])
        M = meta(title, seq, "__" in f)
        if "__" in f and M["grp"].startswith("00"):   # 하위 페이지 제목에 모임 번호가 없으면 부모를 따름
            par = [r for r in rows if r["id"] == f.split("__")[0].split("_")[1]]
            if par: M["grp"], M["date"] = par[0]["grp"], par[0]["date"]
            if M["kind"] == "노트": M["kind"] = "보충"
        r = {"id": pid, "ord": seq * 10 + (1 if "__" in f else 0), "icon": icon, "body": body, "updated": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), **M}
        nin, nout = body.count('data-lec="') + body.count('data-grp="'), body.count("lx-off"); links["in"] += nin; links["out"] += nout; links["ext"] = links.get("ext", 0) + body.count('class="lx-ext"')
        rows.append(r); report.append(f"{f[:2]} {M['grp'][:9]} [{M['kind']}] {M['title'][:30]} | {M['sub'][:30]} | {len(body)}자 · 그림 {len(imgs)} · 잇기 {nin}" + (f" (이어지지 않음 {nout})" if nout else ""))
        r["_imgs"] = imgs
    out = []
    for r in rows:
        cols = ["id", "grp", "ord", "title", "sub", "kind", "date", "icon", "body", "updated"]
        out.append({"sql": f"INSERT OR REPLACE INTO lectures({','.join(cols)},hidden) VALUES({','.join('?' * len(cols))},'')", "params": [r[c] for c in cols]})
    json.dump(out, sys.stdout, ensure_ascii=False)
    json.dump({r["id"]: r["_imgs"] for r in rows}, open(os.path.join(folder, "_imgs.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print("\n".join(report), file=sys.stderr)
    print(f"강의록끼리 잇기 {links['in']}곳 · 바깥 자료 링크 {links.get('ext',0)}곳 · 이어지지 않아 글자로만 둔 곳 {links['out']}곳", file=sys.stderr)

if __name__ == "__main__": main(sys.argv[1])
