# 수신록 그림 만들기(2027-01-02 「옻칠과 금박」 — 팀장님 「고급스러운 디자인으로」. 펼친 책에서 자라는 세 마디 대나무, 깊은 초록 옻칠에 금박)
# → 안드로이드·아이폰·피씨 아이콘, 파비콘, 알림 배지, icon.svg, 링크 미리보기(og-image.jpg), 시작 화면 바탕(splash.jpg)
# 원본 = 아이콘원본_금박대나무.png(챗지피티 그림, 1254px 안팎). 바꾸면 index.html·manifest·app.js ICON_VER 의 날짜도.
# 쓰는 법: cd 일반판/디자인 && python3 그림만들기.py   (Pillow·OpenCV, 나눔명조·유명조 글꼴)
# 예전 그림: 예전_종이대나무/(2026-12-08) · 예전_모소대나무/
import os, cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
A = ".."
PAPER, INK, RED = "#f6f1e7", "#2b2622", "#b5523b"
SRC = Image.open("아이콘원본_금박대나무.png").convert("RGB"); N = SRC.width
px = np.asarray(SRC).astype(int); gold = ((px[..., 0] > 120) & (px[..., 0] - px[..., 2] > 50)).astype("uint8") * 255
gold = cv2.morphologyEx(gold, cv2.MORPH_OPEN, np.ones((5, 5), "uint8")); ys, xs = np.nonzero(gold)
x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max(); cx, cy = (x0 + x1) / 2, (y0 + y1) / 2; span = max(x1 - x0, y1 - y0)
PAD = N; big = Image.fromarray(cv2.copyMakeBorder(np.asarray(SRC), PAD, PAD, PAD, PAD, cv2.BORDER_REFLECT_101))   # 바탕(옻칠)을 사방으로 이어 붙임
def crop(frac, s=1024):   # 무늬가 칸 너비의 frac 만큼 되게, 가운데에
    w = span / frac
    c = big.crop((int(PAD + cx - w / 2), int(PAD + cy - w / 2), int(PAD + cx + w / 2), int(PAD + cy + w / 2)))
    return c.resize((s, s), Image.LANCZOS)
def rounded(im, r=.225):
    m = Image.new("L", (im.width * 2, im.height * 2), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, m.width - 1, m.height - 1), radius=int(m.width * r), fill=255)
    im = im.convert("RGBA"); im.putalpha(m.resize(im.size, Image.LANCZOS)); return im
def save(im, name, s): im.resize((s, s), Image.LANCZOS).save(os.path.join(A, name), optimize=True)
full, mask, tiny = crop(.70), crop(.585), crop(.82, 512)
rnd = rounded(full)
save(rnd, "icon-512.png", 512); save(rnd, "icon-192.png", 192)                       # 피씨(크롬·엣지·윈도)와 앱 안
save(mask, "icon-maskable-512.png", 512); save(mask, "icon-maskable-192.png", 192)   # 안드로이드: 어떤 모양으로 깎여도 무늬가 가운데 80% 원 안에
save(full, "apple-touch-icon.png", 180)                                               # 아이폰: 꽉 찬 네모(모서리는 아이폰이 깎음)
save(rounded(tiny, .2), "favicon-32.png", 32)
rounded(tiny, .2).save(os.path.join(A, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)])
# 무늬만 선으로 — 작은 그림(svg)과 알림 배지
K = 100 / (span / .76); paths = []
for c in cv2.findContours(cv2.GaussianBlur(gold, (0, 0), 2).__gt__(127).astype("uint8"), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]:
    if cv2.contourArea(c) < N * N * .0008: continue
    p = cv2.approxPolyDP(c, N * .0011, True)[:, 0, :]
    paths.append("M" + "L".join(f"{(x - cx) * K + 50:.1f} {(y - cy) * K + 50:.1f}" for x, y in p) + "Z")
MARK = "".join(paths)
def svg(s): return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="{s}" height="{s}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4cf63"/><stop offset=".5" stop-color="#dba62c"/><stop offset="1" stop-color="#f0c450"/></linearGradient>'
    f'<linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d4427"/><stop offset=".45" stop-color="#04200d"/><stop offset="1" stop-color="#12361c"/></linearGradient></defs><rect width="100" height="100" rx="22" fill="url(#b)"/><path d="{MARK}" fill="url(#g)"/></svg>')
open(os.path.join(A, "icon.svg"), "w").write(svg(512)); open(os.path.join(A, "icon-small.svg"), "w").write(svg(64))
b = Image.fromarray(gold).crop((int(cx - span * .56), int(cy - span * .56), int(cx + span * .56), int(cy + span * .56))).resize((96, 96), Image.LANCZOS)
im = Image.new("RGBA", (96, 96), (255, 255, 255, 0)); im.putalpha(b); im.save(os.path.join(A, "badge-96.png"), optimize=True)   # 안드로이드 알림 줄의 흰 그림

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
sh = Image.new("RGBA", (W, H), (0, 0, 0, 0)); ImageDraw.Draw(sh).rounded_rectangle((120, 171, 420, 471), radius=66, fill=(20, 40, 25, 60))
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
