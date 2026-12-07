# 수신록 그림 만들기: icon-full.svg·icon-maskable.svg(모소대나무 캐릭터) → 앱 아이콘 PNG·파비콘·링크 미리보기(og-image.jpg)
# 쓰는 법: cd 일반판/디자인 && python3 그림만들기.py   (맥 qlmanage + Pillow 필요)
import subprocess, os
from PIL import Image, ImageDraw, ImageFont
for f in ("icon-full","icon-maskable"):
    subprocess.run(["qlmanage","-t","-s","1024","-o",".",f+".svg"],capture_output=True)
full=Image.open("icon-full.svg.png").convert("RGBA"); mask=Image.open("icon-maskable.svg.png").convert("RGBA")
A=".."
for n,s,src in [("icon-512.png",512,full),("icon-192.png",192,full),("icon-maskable-512.png",512,mask),("icon-maskable-192.png",192,mask),("apple-touch-icon.png",180,mask),("favicon-32.png",32,full)]:
    src.resize((s,s),Image.LANCZOS).save(os.path.join(A,n))
full.save(os.path.join(A,"favicon.ico"),sizes=[(16,16),(32,32),(48,48)])
W,H=1200,630; bg=Image.new("RGB",(W,H)); d=ImageDraw.Draw(bg)
for y in range(H):
    t=y/H; d.line([(0,y),(W,y)],fill=tuple(int(a+(b-a)*t) for a,b in zip((245,251,246),(214,239,225))))
ic=mask.resize((640,640),Image.LANCZOS); px=ic.load()
for y in range(640):
    for x in range(640):
        r,g,b,a=px[x,y]
        if r>200 and g>225 and b>205 and abs(g-b)<30 and r<250: px[x,y]=(r,g,b,0)
bg.paste(ic,(30,0),ic); d=ImageDraw.Draw(bg); d.ellipse((1032,62,1128,158),fill=(255,217,119))
def font(size,bold):
    for i in range(12):
        try: ft=ImageFont.truetype("/System/Library/Fonts/AppleSDGothicNeo.ttc",size,index=i)
        except Exception: break
        n=ft.getname()[1]
        if (bold and n in ("ExtraBold","Bold","Heavy")) or (not bold and n in ("Regular","Medium")): return ft
    return ImageFont.truetype("/System/Library/Fonts/AppleSDGothicNeo.ttc",size)
d.text((640,170),"수신록",font=font(112,True),fill=(28,59,42))
d.text((648,312),"修 身 錄",font=font(36,False),fill=(63,122,85))
d.text((648,388),"사범의 아침 — 인성 묵상 · 감사일기",font=font(34,True),fill=(44,74,56))
d.text((648,444),"뿌리를 내리고 때를 기다리는 모소대나무처럼",font=font(28,False),fill=(91,124,104))
bg.save(os.path.join(A,"og-image.jpg"),quality=90)
for f in ("icon-full.svg.png","icon-maskable.svg.png"): os.remove(f)
print("그림을 만들었어요")
