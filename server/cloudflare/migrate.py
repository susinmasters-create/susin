# 구글 시트(「수신록 게시판」을 .xlsx로 내려받은 것) → D1 넣기용 SQL 문장들(JSON 목록)
# 쓰는 법: python3 migrate.py ~/Downloads/수신록\ 게시판.xlsx > /tmp/어딘가/rows.json   (메일이 들어 있으니 저장소 밖에 둘 것)
#        또는 시트를 칸별로 읽은 JSON({"posts":[{열:값}…],…})도 받음: python3 migrate.py sheet.json > rows.json
import sys, json, datetime
COLS = {"posts":["pid","uid","nick","wid","kind","title","body","date","tag","created","updated","hidden","img"],
        "reacts":["pid","uid","r","at"], "comments":["cid","pid","uid","nick","text","at","hidden"],
        "users":["uid","email","nick","at","role"], "reports":["at","uid","pid","cid","why"]}
KST = datetime.timezone(datetime.timedelta(hours=9))
def val(h, v):
    if v is None: return ""
    if isinstance(v, datetime.datetime):
        if h == "date": return (v if v.tzinfo else v.replace(tzinfo=KST)).astimezone(KST).strftime("%Y-%m-%d")
        return (v if v.tzinfo else v.replace(tzinfo=KST)).astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    if isinstance(v, datetime.date): return v.strftime("%Y-%m-%d")
    if isinstance(v, float) and v.is_integer(): v = int(v)
    s = str(v)
    return s[1:] if s.startswith("'") else s
if sys.argv[1].endswith(".json"):
    J = json.load(open(sys.argv[1], encoding="utf-8"))
    SH = {t: ([list(L[0].keys())] + [list(r.values()) for r in L] if L else [COLS[t]]) for t, L in J.items()}
else:
    import openpyxl
    wb = openpyxl.load_workbook(sys.argv[1], data_only=True)
    SH = {t: list(wb[t].iter_rows(values_only=True)) for t in wb.sheetnames}
out, cnt = [], {}
for t, C in COLS.items():
    if t not in SH: cnt[t] = "시트 없음"; continue
    rows = SH[t]
    if not rows: cnt[t] = 0; continue
    H = [str(h or "").strip() for h in rows[0]]; n = 0
    for r in rows[1:]:
        o = {h: val(h, r[i] if i < len(r) else None) for i, h in enumerate(H) if h}
        key = {"posts":"pid","comments":"cid","users":"uid"}.get(t)
        if key and not o.get(key): continue
        if t == "reacts" and not (o.get("pid") and o.get("uid") and o.get("r")): continue
        cols = [c for c in C if c in o] if t != "reports" else C
        verb = "INSERT INTO" if t == "reports" else "INSERT OR REPLACE INTO"
        out.append({"sql": f"{verb} {t}({','.join(cols)}) VALUES({','.join('?'*len(cols))})", "params": [o.get(c, "") for c in cols]}); n += 1
    cnt[t] = n
if any(s["sql"].startswith("INSERT OR REPLACE INTO users") and s["params"][0].startswith("demo-") for s in out):
    out.append({"sql": "INSERT OR REPLACE INTO kv(k,v) VALUES('demo','seeded')", "params": []})
json.dump(out, sys.stdout, ensure_ascii=False)
print(json.dumps(cnt, ensure_ascii=False), file=sys.stderr)
