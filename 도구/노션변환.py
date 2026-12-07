# med/YYYY-MM.json → 노션 하위 페이지 글(노션 마크다운). node 없는 맥용(노션변환.js와 같은 결과).
# 쓰는 법: python3 도구/노션변환.py 2027-05 > 결과.md
import json, sys, os, datetime, urllib.parse
ym = sys.argv[1]; H = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
L = json.load(open(os.path.join(H, "med", ym + ".json"), encoding="utf-8"))
V = json.load(open(os.path.join(H, "virtue-months.json"), encoding="utf-8"))[ym]
esc = lambda s: str(s or "").replace("<", "&lt;").replace(">", "&gt;")
W = "월화수목금토일"
img = lambda f: "https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote(f, safe="-_.!~*'()") + "?width=480"
tr = "극기(克己)의 해 — 나의 가치" if V.get("track") == "극기" else "홍익(弘益)의 해 — 우리·모두의 가치"
o = f'<callout icon="🎋" color="green_bg">\n<b>{int(ym[5:])}월의 인성 · {esc(V.get("v"))}</b> — {esc(V.get("id"))} {esc(V.get("hj"))}\n\n{esc(V.get("mean"))} ({tr})\n</callout>\n\n<table-of-contents />\n'
for e in L:
    d = datetime.date.fromisoformat(e["d"])
    o += f'\n## {d.month}월 {d.day}일 ({W[d.weekday()]}) · {esc(e.get("who"))}\n\n'
    if e.get("img"): o += f'![{esc(e.get("imgCap") or e.get("who"))}]({img(e["img"])})\n\n'
    o += f'<quote>\n<b>{esc(e.get("q"))}</b>' + (f'\\\n<i>{esc(e["o"])}</i>' if e.get("o") else "") + '\n</quote>\n\n'
    o += f'— {esc(e.get("who"))}' + (f' ({esc(e["whoInfo"])})' if e.get("whoInfo") else "") + (f' · {esc(e["src"])}' if e.get("src") else "") + '\n\n'
    if e.get("story"): o += esc(e["story"]) + "\n\n"
    if e.get("link"): o += f'<span color="gray">{esc(e["link"])}</span>\n\n'
    if e.get("ask"): o += "**오늘의 묵상**\n\n" + "\n".join("- " + esc(a) for a in e["ask"]) + "\n\n"
    if e.get("act"): o += f'**오늘 도장에서** {esc(e["act"])}\n\n'
    if e.get("ref"): o += '<span color="gray">출처 확인: ' + " · ".join(f'[{i+1}]({r})' for i, r in enumerate(e["ref"])) + "</span>\n"
sys.stdout.write(o)
