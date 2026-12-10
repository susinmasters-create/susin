# 수신록 게시판 일꾼을 Cloudflare에 올림(node·wrangler 없는 맥용 — Cloudflare API를 바로 부름)
# 열쇠(API 토큰)는 팀장님이 ~/.susin_cf_token 에 넣어 둔 것을 읽기만 함 — 화면에 찍거나 저장소에 넣지 않음
# 쓰는 법:
#   python3 cf_deploy.py check                  열쇠·계정 확인
#   python3 cf_deploy.py deploy test            시험 일꾼(susin-board-test, local-* 열쇠 허락) + 시험 D1
#   python3 cf_deploy.py deploy prod            진짜 일꾼(susin-board) + 진짜 D1
#   python3 cf_deploy.py import prod rows.json  migrate.py 결과를 D1에 넣기
#   python3 cf_deploy.py sql prod "SELECT …"    D1에 물어보기
#   python3 cf_deploy.py secret prod           구글 OAuth 비밀번호(GOCSPX-…)를 클립보드에서 읽어 일꾼 비밀 칸 G_CLIENT_SECRET에 넣음 — 팀장님이 직접 돌림, 값은 화면에 찍지 않음
import json, os, re, sys, urllib.request, urllib.error, uuid
H = os.path.dirname(os.path.abspath(__file__))
API = "https://api.cloudflare.com/client/v4"
TOKEN = open(os.path.expanduser("~/.susin_cf_token")).read().strip()
NAMES = {"test": ("susin-board-test", "susin-board-test"), "prod": ("susin-board", "susin-board")}

def call(method, path, body=None, ctype="application/json", raw=False):
    data = body if (raw or body is None) else json.dumps(body).encode()
    req = urllib.request.Request(API + path, data=data, method=method, headers={"Authorization": "Bearer " + TOKEN, "Content-Type": ctype})
    try:
        with urllib.request.urlopen(req, timeout=90) as r: j = json.loads(r.read())
    except urllib.error.HTTPError as e:
        try: j = json.loads(e.read())
        except Exception: raise SystemExit(f"Cloudflare 오류 {e.code} {path}")
    if not j.get("success"): raise SystemExit(f"Cloudflare 거절 {path}: " + "; ".join(str(x.get("message")) for x in j.get("errors", [])))
    return j["result"]

def account():
    L = call("GET", "/accounts")
    if not L: raise SystemExit("이 열쇠로 볼 수 있는 계정이 없어요")
    return L[0]["id"]

def d1(acc, name, create=True):
    for d in call("GET", f"/accounts/{acc}/d1/database?name={name}"):
        if d["name"] == name: return d["uuid"]
    if not create: raise SystemExit("D1이 없어요: " + name)
    return call("POST", f"/accounts/{acc}/d1/database", {"name": name})["uuid"]

def q(acc, db, sql, params=None):
    return call("POST", f"/accounts/{acc}/d1/database/{db}/query", {"sql": sql, "params": params or []})

def admins():
    code = open(os.path.join(H, "..", "Code.js"), encoding="utf-8").read()
    m = re.search(r"const ADMINS_ = (\[[^\]]*\])", code)
    return ",".join(json.loads(m.group(1))) if m else ""

def deploy(which):
    acc = account(); script, dbname = NAMES[which]; db = d1(acc, dbname)
    sch = "\n".join(l for l in open(os.path.join(H, "schema.sql"), encoding="utf-8").read().splitlines() if not l.strip().startswith("--"))
    for st in [x.strip() for x in sch.split(";") if x.strip()]: q(acc, db, st)
    os.system(f'python3 "{os.path.join(H, "build.py")}" > /dev/null')
    src = open(os.path.join(H, "worker.js"), "rb").read()
    binds = [{"type": "d1", "name": "DB", "id": db}, {"type": "plain_text", "name": "ADMINS", "text": admins()}]
    kp = os.path.join(H, "..", "..", "..", "매뉴얼", "수신록", "book.key")   # 『모소의 아침』을 여는 열쇠(비공개 저장소에만 있음, 2026-12-10) — 대사범·정예원우에게만 일꾼이 내어 줌
    if os.path.exists(kp): binds.append({"type": "secret_text", "name": "BOOK_KEY", "text": open(kp).read().strip()})
    elif which == "prod": raise SystemExit("매뉴얼/수신록/book.key 가 없어요 — 안내서 저장소를 git pull 한 뒤 다시 해 주세요(없이 올리면 아무도 책을 못 엶)")
    if which == "test":   # 시험 일꾼: local-* 열쇠는 이 맥에만 있는 시험 비밀값(~/.susin_test_secret)과 함께 와야 받음(2026-12-08 보안 점검)
        tp = os.path.expanduser("~/.susin_test_secret")
        if not os.path.exists(tp):
            import secrets; open(tp, "w").write(secrets.token_hex(16)); os.chmod(tp, 0o600)
        binds += [{"type": "plain_text", "name": "TEST_TOKENS", "text": "1"}, {"type": "secret_text", "name": "TEST_SECRET", "text": open(tp).read().strip()}]
    meta = {"main_module": "worker.js", "compatibility_date": "2026-11-01", "bindings": binds, "keep_bindings": ["secret_text"]}   # 비밀 칸(G_CLIENT_SECRET)은 올릴 때 지우지 않고 남김
    bd = "----susin" + uuid.uuid4().hex
    body = (f"--{bd}\r\nContent-Disposition: form-data; name=\"metadata\"\r\nContent-Type: application/json\r\n\r\n{json.dumps(meta)}\r\n"
            f"--{bd}\r\nContent-Disposition: form-data; name=\"worker.js\"; filename=\"worker.js\"\r\nContent-Type: application/javascript+module\r\n\r\n").encode() + src + f"\r\n--{bd}--\r\n".encode()
    call("PUT", f"/accounts/{acc}/workers/scripts/{script}", body, ctype="multipart/form-data; boundary=" + bd, raw=True)
    try: sub = call("GET", f"/accounts/{acc}/workers/subdomain")["subdomain"]
    except SystemExit: sub = ""
    if not sub:
        sub = "susin" + uuid.uuid4().hex[:6]
        call("PUT", f"/accounts/{acc}/workers/subdomain", {"subdomain": sub})
    call("POST", f"/accounts/{acc}/workers/scripts/{script}/subdomain", {"enabled": True, "previews_enabled": False})
    if which == "prod":   # 하루 세 번 알림(2026-12-08) — 매시 정각 시계(pushTick), 시험 일꾼에는 걸지 않음
        call("PUT", f"/accounts/{acc}/workers/scripts/{script}/schedules", [{"cron": "0 * * * *"}])
    url = f"https://{script}.{sub}.workers.dev"
    print("올림:", url, "· D1", dbname)
    return url

def secret(which):
    import subprocess
    v = subprocess.run(["pbpaste"], capture_output=True, text=True).stdout.strip()
    if not re.fullmatch(r"GOCSPX-[\w\-]{20,60}", v): raise SystemExit("클립보드에 구글 비밀번호(GOCSPX-…)가 없어요 — 구글 클라우드에서 복사 그림(⧉)을 누른 뒤 다시 돌려 주세요")
    acc = account(); script = NAMES[which][0]
    call("PUT", f"/accounts/{acc}/workers/scripts/{script}/secrets", {"name": "G_CLIENT_SECRET", "text": v, "type": "secret_text"})
    print(f"넣음: {script} · G_CLIENT_SECRET (끝 {v[-4:]})")

def do_import(which, path):
    acc = account(); db = d1(acc, NAMES[which][1], create=False); L = json.load(open(path, encoding="utf-8")); n = 0
    for s in L: q(acc, db, s["sql"], s["params"]); n += 1
    print("넣음", n, "줄")

if __name__ == "__main__":
    a = sys.argv[1:]
    if not a or a[0] == "check": print("계정 확인됨" if account() else "")
    elif a[0] == "deploy": deploy(a[1])
    elif a[0] == "import": do_import(a[1], a[2])
    elif a[0] == "secret": secret(a[1])
    elif a[0] == "sql":
        acc = account(); r = q(acc, d1(acc, NAMES[a[1]][1], create=False), a[2]); print(json.dumps(r[0]["results"] if isinstance(r, list) else r, ensure_ascii=False)[:3000])
