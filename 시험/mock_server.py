# 수신록 시험용 가짜 서버 (localhost 전용) — 아침 서재 시험/mock_server.py 를 옮겨 와 「함께」 게시판(/board)을 더함
# 사용: python3 mock_server.py <seojae 폴더> <포트>
import http.server, json, os, sys, threading

ROOT = os.path.abspath(sys.argv[1])
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8790
STATE = {"data": None, "rev": 0, "posts": 0}
LOCK = threading.Lock()


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        # 2026-11-18 앱 파일 나누기: app.js·app.css 를 고친 뒤 새로 고침하면 늘 새 파일이 오게(브라우저가 옛것을 쓰지 않게)
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _json(self, obj, code=200):
        b = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        p = self.path.split("?")[0]
        if p == "/api/data":
            with LOCK:
                d = STATE["data"] or {"writings": [], "rev": 0}
                return self._json(d)
        if p == "/api/rev":
            with LOCK:
                return self._json({"rev": STATE["rev"]})
        if p == "/api/config":
            return self._json({"notion": False, "server": "mock"})
        if p == "/api/_state":   # 시험용: 서버에 저장된 내용 보기
            with LOCK:
                return self._json({"rev": STATE["rev"], "posts": STATE["posts"], "data": STATE["data"]})
        if p == "/api/books/suggest":   # 시험용 「혹시 이 책?」: 1초 쉬었다가 후보 둘
            import time; time.sleep(1)
            return self._json({"suggest": [{"q": "아몬드", "n": 57, "t": "아몬드", "a": "손원평"}, {"q": "손원평", "n": 9, "t": "서른의 반격", "a": "손원평"}]})
        if p == "/api/books":   # 시험용 책 찾기: 어떤 검색어든 57권(12권씩), 「오타」가 들어가면 0권 + 비슷한 이름 후보
            from urllib.parse import urlparse, parse_qs
            qs = parse_qs(urlparse(self.path).query); q = (qs.get("q") or [""])[0]; page = max(1, min(50, int((qs.get("page") or ["1"])[0] or 1)))
            if "오타" in q:
                return self._json({"results": [], "page": 1, "pages": 0, "total": 0, "src": "", "errors": [], "few": True})
            n = 57; f = (page - 1) * 12
            res = [{"title": "%s %d" % (q, i + 1), "authors": ["지은이"], "publisher": "출판사", "isbn": "97800000%02d" % i, "cover": "", "source": "카카오"} for i in range(f, min(n, f + 12))]
            return self._json({"results": res, "page": page, "pages": 5, "total": n, "src": "kakao", "errors": [], "few": False})
        if p.startswith("/api/"):
            return self._json([] if "books" in p else {"ok": True})
        return super().do_GET()

    def do_POST(self):
        p = self.path.split("?")[0]
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n).decode("utf-8", "replace")
        if p == "/api/data":
            with LOCK:
                try:
                    d = json.loads(body)
                except Exception:
                    return self._json({"ok": False, "error": "bad json"}, 400)
                STATE["rev"] += 1
                STATE["posts"] += 1
                d["rev"] = STATE["rev"]
                STATE["data"] = d
                return self._json({"ok": True, "rev": STATE["rev"]})
        if p == "/api/music":   # 시험용 찬송가·CCM: 찬송가 한 곡 · CCM 갈래마다 7곡(다시 고르면 다른 곡) — 영상 번호는 가짜
            try:
                b = json.loads(body or "{}")
            except Exception:
                b = {}
            if b.get("kind") == "ccm":
                m = b.get("mode") or "word"; MUSIC_N[m] = MUSIC_N.get(m, 0) + (1 if b.get("refresh") else 0); k = MUSIC_N[m]
                nm = {"word": "말씀 찬양", "new": "새 노래", "trend": "인기 찬양", "all": "사랑받은 찬양"}.get(m, "찬양")
                return self._json({"ok": True, "mode": m, "ccm": [{"song": "%s %d" % (nm, k * 7 + i + 1), "artist": "사역팀 %d" % (i % 4 + 1), "why": "목자 되신 주님" if m == "word" else "", "views": 0 if m == "word" else 1250000 - i * 90000,
                    "id": ("m%s%dxxxxxxxxxx" % (m[0], k * 7 + i))[:11], "title": "%s %d" % (nm, k * 7 + i + 1), "ym": i % 2 == 0} for i in range(7)]})
            return self._json({"ok": True, "hymn": {"id": "hymnxxxxxxx", "title": "새찬송가 %s장" % b.get("hymn", ""), "ch": "합창 - Topic", "ym": True}})
        if p == "/tg":   # 책 잇기 시험: 아침서재개발/시험/tg_server.mjs(8899)로 넘김
            import urllib.request
            try:
                return self._json(json.loads(urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8899/", data=body.encode(), headers={"X-App": "su"}), timeout=10).read()))
            except Exception as e:
                return self._json({"ok": False, "error": str(e)}, 502)
        if p == "/board":
            try:
                req = json.loads(body or "{}")
            except Exception:
                req = {}
            with LOCK:
                return self._json(b_call(req))
        if p == "/api/_reset":
            with LOCK:
                STATE.update({"data": None, "rev": 0, "posts": 0})
            return self._json({"ok": True})
        return self._json({"ok": True})


MUSIC_N = {}

# ── 「함께」 게시판 흉내(server/Code.js 와 같은 요청·답) — tok 이 "local-a"면 사람 A, "local-b"면 사람 B
import uuid, datetime
B = {"users": {}, "posts": [], "reacts": [], "comments": [], "reports": []}
def b_now(): return datetime.datetime.utcnow().isoformat() + "Z"
DEMO = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "demo.json"), encoding="utf-8"))   # 가상 원우 셋의 본보기(서버 Code.js 의 DEMO_ 와 같은 내용)
def b_demo():
    now = datetime.datetime.now(); NK = dict(DEMO["users"])
    def at(ago, h):
        d = (now - datetime.timedelta(days=ago)).strftime("%Y-%m-%d"); return d, d + "T%02d:00:00+09:00" % h
    for k, n in DEMO["users"]: B["users"]["demo-" + k] = {"nick": n, "role": ""}
    for i, o in enumerate(DEMO["posts"]):
        d, t = at(o["ago"], o["h"])
        B["posts"].append({"pid": "demop%d" % i, "uid": "demo-" + o["u"], "nick": NK[o["u"]], "wid": "demo%d" % i, "kind": o["kind"], "title": o.get("title", ""), "body": o["body"], "date": d, "tag": o.get("tag", ""), "img": "", "created": t, "updated": t})
    for i, c in enumerate(DEMO["comments"]):
        d, t = at(c["ago"], c["h"]); B["comments"].append({"cid": "democ%d" % i, "pid": "demop%d" % c["p"], "uid": "demo-" + c["u"], "nick": NK[c["u"]], "text": c["text"], "at": t})
    for pi, u, r in DEMO["reacts"]: B["reacts"].append({"pid": "demop%d" % pi, "uid": "demo-" + u, "r": r})
b_demo()
def b_call(req):
    fn = req.get("fn"); a = (req.get("args") or [{}])[0] or {}; tok = req.get("tok") or ""
    me = None
    if tok.startswith("local-"):
        uid = tok; u = B["users"].get(uid); me = {"uid": uid, "nick": u["nick"] if u else "", "admin": uid == "local-a"}
    if fn in ("hello", "mags", "mag"):   # 매거진 시험(2027-01-02): 비공개 저장소 수신록매거진/묶은것/<달>.json 을 그대로 읽음. tok local-b = 자격 없는 사람
        ok = tok == "local-a"
        if fn == "hello": return {"ok": True, "result": {"nick": "시험", "role": "대사범" if ok else "", "admin": ok, "lec": ok, "book": False, "key": "", "agree": "y"}}
        if not ok: return {"ok": False, "lec": False, "error": "매거진은 강의록을 볼 수 있는 원우께 열려 있어요"}
        import glob
        L = [json.load(open(f, encoding="utf-8")) for f in sorted(glob.glob(os.path.join(ROOT, "..", "수신록매거진", "묶은것", "20??-??.json")), reverse=True)]
        if fn == "mags": return {"ok": True, "result": {"items": [{**j["head"], "m": j["body"]["m"], "at": j["at"]} for j in L]}}
        j = next((j for j in L if j["body"]["m"] == a.get("m")), None)
        return {"ok": True, "result": {"m": a.get("m"), "at": j["at"], "body": j["body"]}} if j else {"ok": False, "error": "없는 호예요"}
    if fn not in ("list", "comments") and not me: return {"ok": False, "auth": False, "error": "구글 연결이 필요해요"}
    R = ["cheer", "thanks", "with"]
    if fn == "join":
        if a.get("auto") and me["nick"]: return {"ok": True, "result": {"nick": me["nick"], "admin": me["admin"], "kept": True}}
        nick = str(a.get("nick", "")).strip()[:16]
        if len(nick) < 2: return {"ok": False, "error": "별명은 두 글자 이상으로 지어 주세요"}
        if any(u["nick"] == nick and k != me["uid"] for k, u in B["users"].items()): return {"ok": False, "error": "이미 쓰는 별명이에요 — 다른 별명을 골라 주세요"}
        B["users"][me["uid"]] = {"nick": nick}
        for p in B["posts"]:
            if p["uid"] == me["uid"]: p["nick"] = nick
        return {"ok": True, "result": {"nick": nick, "admin": me["admin"]}}
    if fn == "list":
        K = ["thanks", "med", "review", "reading"]; by = "updated" if a.get("sort") == "updated" else "created"
        hid = bool(a.get("hidden") and me and me["admin"])
        P = [p for p in B["posts"] if bool(p.get("hidden")) == hid and p["kind"] in K and (p["kind"] in ("review", "reading") if a.get("kind") == "book" else (not a.get("kind") or p["kind"] == a["kind"])) and (not a.get("mine") or (me and p["uid"] == me["uid"]))]
        P.sort(key=lambda p: p[by], reverse=True)
        if a.get("before"): P = [p for p in P if p[by] < a["before"]]
        lim = min(int(a.get("limit") or 20), 120); page = P[:lim]
        def view(p):
            return {k: p[k] for k in ("pid", "nick", "kind", "title", "body", "date", "tag", "created", "updated")} | {"img": p.get("img", ""), "demo": p["uid"].startswith("demo-"), "hidden": p.get("hidden", "") if hid else ""} | {"role": B["users"].get(p["uid"], {}).get("role", ""), "mine": bool(me and p["uid"] == me["uid"]),
                "re": {r: sum(1 for x in B["reacts"] if x["pid"] == p["pid"] and x["r"] == r) for r in R},
                "my": [x["r"] for x in B["reacts"] if me and x["pid"] == p["pid"] and x["uid"] == me["uid"]],
                "nc": sum(1 for c in B["comments"] if c["pid"] == p["pid"]),
                "cm": [{"cid": c["cid"], "nick": c["nick"], "role": B["users"].get(c["uid"], {}).get("role", ""), "text": c["text"], "at": c["at"], "author": c["uid"] == p["uid"], "demo": c["uid"].startswith("demo-"), "mine": bool(me and c["uid"] == me["uid"])} for c in B["comments"] if c["pid"] == p["pid"]] if a.get("cm") else None}
        return {"ok": True, "result": {"posts": [view(p) for p in page], "more": len(P) > lim, "me": {"nick": me["nick"], "admin": me["admin"], "lec": me["uid"] != "local-b"} if me else None}}
    if fn == "upsert":
        if not me["nick"]: return {"ok": False, "error": "먼저 별명을 정해 주세요"}
        if not str(a.get("body", "")).strip(): return {"ok": False, "error": "빈 글은 올리지 않아요"}
        if a.get("kind") not in ("thanks", "med", "review", "reading"): return {"ok": False, "error": "이 갈래는 게시판에 올리지 않아요"}
        o = {"uid": me["uid"], "nick": me["nick"], "wid": a.get("wid"), "kind": a.get("kind", ""), "title": a.get("title", "")[:120], "body": a.get("body", "")[:6000], "date": a.get("date", ""), "tag": a.get("tag", ""), "img": a.get("img", "") if str(a.get("img", "")).startswith("https://") else "", "updated": b_now()}
        for p in B["posts"]:
            if p["uid"] == me["uid"] and p["wid"] == o["wid"]: p.update(o); return {"ok": True, "result": {"pid": p["pid"]}}
        o.update({"pid": uuid.uuid4().hex[:12], "created": b_now()}); B["posts"].append(o); return {"ok": True, "result": {"pid": o["pid"]}}
    if fn == "remove":
        B["posts"] = [p for p in B["posts"] if not (p["uid"] == me["uid"] and (p["wid"] == a.get("wid") or p["pid"] == a.get("pid")))]; return {"ok": True, "result": {"gone": True}}
    if fn == "react":
        x = [q for q in B["reacts"] if q["pid"] == a.get("pid") and q["uid"] == me["uid"] and q["r"] == a.get("r")]
        if x: B["reacts"].remove(x[0]); return {"ok": True, "result": {"on": False}}
        B["reacts"].append({"pid": a.get("pid"), "uid": me["uid"], "r": a.get("r")}); return {"ok": True, "result": {"on": True}}
    if fn == "comments":
        au = next((p["uid"] for p in B["posts"] if p["pid"] == a.get("pid")), "")
        return {"ok": True, "result": [{"cid": c["cid"], "nick": c["nick"], "role": B["users"].get(c["uid"], {}).get("role", ""), "text": c["text"], "at": c["at"], "author": c["uid"] == au, "demo": c["uid"].startswith("demo-"), "mine": bool(me and c["uid"] == me["uid"])} for c in B["comments"] if c["pid"] == a.get("pid")]}
    if fn == "comment":
        if not me["nick"]: return {"ok": False, "error": "먼저 별명을 정해 주세요"}   # 진짜 서버(comment_)와 같게
        t = str(a.get("text", "")).strip()[:500]
        if not t: return {"ok": False, "error": "빈 댓글이에요"}
        c = {"cid": uuid.uuid4().hex[:12], "pid": a.get("pid"), "uid": me["uid"], "nick": me["nick"], "text": t, "at": b_now()}; B["comments"].append(c); return {"ok": True, "result": {"cid": c["cid"]}}
    if fn == "uncomment":
        B["comments"] = [c for c in B["comments"] if not (c["cid"] == a.get("cid") and (c["uid"] == me["uid"] or me["admin"]))]; return {"ok": True, "result": {"gone": True}}
    if fn == "setRole":
        for k, u in B["users"].items():
            if u["nick"] == a.get("nick"): u["role"] = str(a.get("role", ""))[:12]; return {"ok": True, "result": {"ok": True}}
        return {"ok": False, "error": "그 별명을 찾지 못했어요"}
    if fn == "mine":
        return {"ok": True, "result": [{"wid": p["wid"], "pid": p["pid"]} for p in B["posts"] if p["uid"] == me["uid"]]}
    if fn == "leave":
        B["posts"] = [p for p in B["posts"] if p["uid"] != me["uid"]]; B["comments"] = [c for c in B["comments"] if c["uid"] != me["uid"]]; B["reacts"] = [x for x in B["reacts"] if x["uid"] != me["uid"]]
        if a.get("forget"): B["users"].pop(me["uid"], None)
        return {"ok": True, "result": {"gone": True}}
    if fn == "report":
        B["reports"].append({"at": b_now(), "uid": me["uid"], "pid": a.get("pid", ""), "cid": a.get("cid", ""), "why": str(a.get("why", ""))[:300]}); return {"ok": True, "result": {"ok": True}}
    if fn == "hide":
        if not me["admin"]: return {"ok": False, "error": "관리자만 할 수 있어요"}
        for p in B["posts"]:
            if p["pid"] == a.get("pid"): p["hidden"] = "" if a.get("on") is False else "관리자"
        return {"ok": True, "result": {"ok": True}}
    if fn == "members":
        if not me["admin"]: return {"ok": False, "error": "관리자만 볼 수 있어요"}
        L = [{"nick": u["nick"], "role": u.get("role", ""), "email": k + "@test", "admin": k == "local-a", "demo": k.startswith("demo-"), "at": "", "posts": sum(1 for p in B["posts"] if p["uid"] == k)} for k, u in B["users"].items()]
        L.sort(key=lambda x: (not x["admin"], x["nick"])); return {"ok": True, "result": L}
    if fn == "reports":
        if not me["admin"]: return {"ok": False, "error": "관리자만 볼 수 있어요"}
        out = []
        for r in reversed(B["reports"][-100:]):
            p = next((x for x in B["posts"] if x["pid"] == r["pid"]), None); c = next((x for x in B["comments"] if r["cid"] and x["cid"] == r["cid"]), None)
            out.append({"at": r["at"], "why": r["why"], "pid": r["pid"], "cid": r["cid"], "nick": (c or p or {}).get("nick", ""), "text": (c["text"] if c else (p["body"] if p else "(지워진 글)"))[:200], "hidden": (p or {}).get("hidden", ""), "gone": not p})
        return {"ok": True, "result": out}
    return {"ok": False, "error": "모르는 요청"}
http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
