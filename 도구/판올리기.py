# 수신록 판올리기: 지문(?v=) 맞추고 build(새 값)·APP_VER(0.1씩)·version.json 을 함께 — 배포 전에 늘
# 쓰는 법: cd 일반판 && python3 도구/판올리기.py
import re, json, hashlib, subprocess, os, time
os.chdir(os.path.join(os.path.dirname(__file__), ".."))
subprocess.run(["python3", "../도구/판올리기.py", "--fp", "."], capture_output=True)   # 지문은 공용 도구로(--fp 만)
s = open("index.html", encoding="utf-8").read()
m = re.search(r'const APP_BUILD="([^"]*)"; const APP_VER="([\d.]+)"', s)
old_v = m.group(2); a, b = old_v.split("."); b = int(b) + 1
new_v = f"{int(a)+1}.0" if b >= 10 else f"{a}.{b}"
h = hashlib.sha1((open("app.js","rb").read() + open("app.css","rb").read() + str(time.time()).encode())).hexdigest()[:10]
s = s.replace(m.group(0), f'const APP_BUILD="{h}"; const APP_VER="{new_v}"')
open("index.html", "w", encoding="utf-8").write(s)
json.dump({"build": h, "ver": new_v}, open("version.json", "w"))
print(f"판 {old_v} → {new_v} · build {h}")
