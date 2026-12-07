# worker.src.js + Code.js의 가상 원우 본보기(DEMO_) → worker.js (Cloudflare에 올리는 파일)
import re, os
H = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(H, "worker.src.js"), encoding="utf-8").read()
code = open(os.path.join(H, "..", "Code.js"), encoding="utf-8").read()
m = re.search(r"^const DEMO_ = (\{.*\});$", code, re.M)
if not m: raise SystemExit("Code.js에서 DEMO_를 찾지 못함")
assert src.count("/*DEMO*/null") == 1
open(os.path.join(H, "worker.js"), "w", encoding="utf-8").write(src.replace("/*DEMO*/null", m.group(1)))
print("worker.js", os.path.getsize(os.path.join(H, "worker.js")), "bytes")
