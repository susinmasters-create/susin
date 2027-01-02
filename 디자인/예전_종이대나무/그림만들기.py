# 수신록 그림 만들기(2026-12-08 새 얼굴 「대나무와 책」 — 펼친 책 위에 곧게 선 대나무 한 줄기 + 작은 주홍 도장)
# → icon.svg·icon-small.svg·앱 아이콘 PNG·파비콘·링크 미리보기(og-image.jpg)·시작 화면 바탕(splash.jpg)
# 쓰는 법: cd 일반판/디자인 && python3 그림만들기.py   (맥 qlmanage + Pillow, 나눔명조·유명조 글꼴)
# 예전 모소대나무 캐릭터 그림은 예전_모소대나무/ 에 둠
import subprocess, os
from PIL import Image, ImageDraw, ImageFont
A = ".."
PAPER, CARD, INK, RED, GRN = "#f6f1e7", "#fffdf8", "#2b2622", "#b5523b", "#3e7465"

# 그림 한 장(0~100 칸) — 책·대나무 세 마디·잎 둘·도장
ART = f'''<path d="M18 73 Q34 65 50 72 Q66 65 82 73" fill="none" stroke="{INK}" stroke-width="3.2" stroke-linecap="round"/>
<path d="M20 79 Q35 72 50 78 Q65 72 80 79" fill="none" stroke="{INK}" stroke-width="1.5" stroke-linecap="round" opacity=".5"/>
<g stroke="{GRN}" stroke-width="5" stroke-linecap="round"><line x1="50" y1="67" x2="50" y2="53"/><line x1="50" y1="48.5" x2="50" y2="35"/><line x1="50" y1="30.5" x2="50" y2="19"/></g>
<path d="M50 42 Q61 32 72 32 Q63 40 50 42Z" fill="{GRN}"/><path d="M50 28 Q41 19 32 19.5 Q40 26 50 28Z" fill="{GRN}"/>
<rect x="72" y="13" width="9" height="9" rx="1.5" fill="{RED}"/>'''

def svg(kind, px=1024):
    if kind == "round":    # 둥근 모서리 아이콘(브라우저·앱 안 그림)
        body = f'<rect width="100" height="100" rx="22" fill="{CARD}"/>{ART}'
    else:                  # 꽉 찬 네모 — 휴대폰이 스스로 깎음(maskable 은 가운데 80% 안에, 아이폰은 조금 크게)
        s = .78 if kind == "mask" else .88
        body = f'<rect width="100" height="100" fill="{CARD}"/><g transform="translate(50 47) scale({s}) translate(-50 -47)">{ART}</g>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="{px}" height="{px}">{body}</svg>'

open(os.path.join(A, "icon.svg"), "w").write(svg("round", 512))
open(os.path.join(A, "icon-small.svg"), "w").write(svg("round", 64))

def render(kind):
    f = f"_tmp_{kind}.svg"; open(f, "w").write(svg(kind))
    subprocess.run(["qlmanage", "-t", "-s", "1024", "-o", ".", f], capture_output=True)
    im = Image.open(f + ".png").convert("RGBA"); os.remove(f); os.remove(f + ".png")
    return im
rnd, mask, apple = render("round"), render("mask"), render("apple")
# qlmanage 는 둥근 모서리 바깥을 흰색으로 채울 수 있음 → 모서리 바깥을 투명하게
cut = Image.new("L", rnd.size, 0); ImageDraw.Draw(cut).rounded_rectangle((0, 0, rnd.width - 1, rnd.height - 1), radius=int(rnd.width * .22), fill=255)
rnd.putalpha(cut)
for n, s, src in [("icon-512.png", 512, rnd), ("icon-192.png", 192, rnd), ("icon-maskable-512.png", 512, mask),
                  ("icon-maskable-192.png", 192, mask), ("apple-touch-icon.png", 180, apple.convert("RGB")), ("favicon-32.png", 32, rnd)]:
    src.resize((s, s), Image.LANCZOS).save(os.path.join(A, n))
rnd.save(os.path.join(A, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)])

# 링크 미리보기 1200×630 — 종이 바탕, 왼쪽 아이콘, 오른쪽 이름
def font(path, size, want=None):
    for i in range(16):
        try: ft = ImageFont.truetype(path, size, index=i)
        except Exception: break
        if want is None or ft.getname()[1] in want: return ft
    return ImageFont.truetype(path, size)
NM = os.path.expanduser("~/Library/Fonts/")
nmX, nmB = NM + "NanumMyeongjoExtraBold.ttf", NM + "NanumMyeongjoBold.ttf"
import glob
SONG = (glob.glob("/System/Library/AssetsV2/com_apple_MobileAsset_Font8/*/AssetData/YuMincho.ttc") or ["/System/Library/Fonts/Supplemental/AppleMyungjo.ttf"])[0]   # 나눔명조에는 한자가 없어 「修身錄」만 유명조로(없으면 애플명조)
W, H = 1200, 630; bg = Image.new("RGB", (W, H), PAPER); d = ImageDraw.Draw(bg)
ic = rnd.resize((300, 300), Image.LANCZOS)
sh = Image.new("RGBA", (W, H), (0, 0, 0, 0)); ImageDraw.Draw(sh).rounded_rectangle((120, 171, 420, 471), radius=66, fill=(90, 70, 40, 22))
bg.paste(sh, (0, 0), sh); bg.paste(ic, (120, 165), ic)
d.text((490, 300), "수신록", font=font(nmX, 118), fill=INK, anchor="ls")
f1 = font(SONG, 36, ("Demibold", "Regular")); x = 494
d.text((x, 370), "修身錄", font=f1, fill="#6b6157", anchor="ls"); x += d.textlength("修身錄", font=f1)
d.text((x, 370), " · 사범의 아침 기록", font=font(nmB, 38), fill="#6b6157", anchor="ls")
d.line([(494, 415), (760, 415)], fill=RED, width=3)
d.text((494, 470), "묵상 · 다이어리 · 책 · 글방", font=font(nmB, 30), fill="#8a7f73", anchor="ls")
bg.save(os.path.join(A, "og-image.jpg"), quality=90)

# 설치한 앱 시작 화면 바탕(아이콘이 가운데 올라감) — 옅은 종이 빛
SW, SH = 1080, 1920; sp = Image.new("RGB", (SW, SH)); ds = ImageDraw.Draw(sp)
for y in range(SH):
    t = y / SH; ds.line([(0, y), (SW, y)], fill=tuple(int(a + (b - a) * t) for a, b in zip((251, 248, 241), (240, 233, 221))))
sp.save(os.path.join(A, "splash.jpg"), quality=88)
print("그림을 만들었어요")
