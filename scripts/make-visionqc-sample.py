"""Synthetic street-ish scenes + YOLO labels for Vision QC screenshots (no client data)."""
from PIL import Image, ImageDraw, ImageFilter
import random, os
random.seed(7)
root = "/Users/lilo/.hermes/cache/scratch/vqc_sample"
img_dir, lbl_dir = f"{root}/images", f"{root}/labels"
os.makedirs(img_dir, exist_ok=True); os.makedirs(lbl_dir, exist_ok=True)
CLASSES = ["car", "sign", "person", "light"]
W, H = 960, 600
def scene(i):
    sky = (random.randint(150, 200), random.randint(180, 215), random.randint(215, 240))
    im = Image.new("RGB", (W, H), sky)
    d = ImageDraw.Draw(im)
    # road + buildings
    d.rectangle([0, 380, W, H], fill=(70, 70, 76))
    d.rectangle([0, 370, W, 382], fill=(190, 190, 190))
    for k in range(6):
        x = k * 170 + random.randint(-20, 20); h = random.randint(120, 260)
        d.rectangle([x, 370 - h, x + 140, 372], fill=(random.randint(120, 170),) * 3)
        for wy in range(380 - h, 360, 30):
            for wx in range(x + 12, x + 130, 28):
                d.rectangle([wx, wy, wx + 14, wy + 18], fill=(230, 225, 190))
    for y in range(400, H, 60):
        d.rectangle([W // 2 - 6, y, W // 2 + 6, y + 30], fill=(240, 220, 90))
    boxes = []
    # cars
    for _ in range(random.randint(1, 3)):
        cw, ch = random.randint(140, 220), random.randint(70, 100)
        x = random.randint(20, W - cw - 20); y = random.randint(400, H - ch - 10)
        col = random.choice([(200, 60, 50), (40, 90, 170), (235, 235, 235), (30, 30, 30), (220, 170, 40)])
        d.rounded_rectangle([x, y + 20, x + cw, y + ch], 14, fill=col)
        d.rounded_rectangle([x + cw * 0.2, y, x + cw * 0.8, y + ch * 0.55], 12, fill=col)
        d.rectangle([x + cw * 0.25, y + 8, x + cw * 0.75, y + ch * 0.45], fill=(150, 200, 230))
        for wx in (x + 30, x + cw - 30):
            d.ellipse([wx - 18, y + ch - 18, wx + 18, y + ch + 18], fill=(20, 20, 20))
        boxes.append((0, x, y, x + cw, y + ch + 18))
    # signs
    for _ in range(random.randint(1, 2)):
        x = random.randint(40, W - 80); top = random.randint(180, 300)
        d.rectangle([x + 18, top, x + 24, 380], fill=(120, 120, 120))
        d.ellipse([x, top - 42, x + 42, top], fill=(220, 40, 40), outline="white", width=4)
        boxes.append((1, x, top - 42, x + 42, top))
    # person
    if random.random() < 0.7:
        x = random.randint(60, W - 60); y = random.randint(330, 420)
        d.ellipse([x - 12, y - 70, x + 12, y - 46], fill=(230, 190, 160))
        d.rounded_rectangle([x - 16, y - 46, x + 16, y], 6, fill=(60, 120, 90))
        d.rectangle([x - 14, y, x - 3, y + 50], fill=(40, 40, 70)); d.rectangle([x + 3, y, x + 14, y + 50], fill=(40, 40, 70))
        boxes.append((2, x - 16, y - 70, x + 16, y + 50))
    # traffic light
    if random.random() < 0.6:
        x = random.randint(100, W - 100)
        d.rectangle([x, 150, x + 36, 250], fill=(30, 30, 30))
        for j, c in enumerate([(230, 40, 40), (240, 200, 40), (60, 200, 90)]):
            d.ellipse([x + 6, 158 + j * 30, x + 30, 182 + j * 30], fill=c if j == 2 else (80, 80, 80))
        d.rectangle([x + 16, 250, x + 20, 380], fill=(90, 90, 90))
        boxes.append((3, x, 150, x + 36, 250))
    return im.filter(ImageFilter.GaussianBlur(0.4)), boxes
for i in range(1, 11):
    im, boxes = scene(i)
    name = f"frame_{i:04d}"
    im.save(f"{img_dir}/{name}.jpg", quality=88)
    if i == 9:  # missing label -> UNMATCH
        continue
    with open(f"{lbl_dir}/{name}.txt", "w") as f:
        for c, x1, y1, x2, y2 in boxes:
            if i == 4 and c == 0:
                c = 1  # class mismatch example
            f.write(f"{c} {(x1+x2)/2/W:.6f} {(y1+y2)/2/H:.6f} {(x2-x1)/W:.6f} {(y2-y1)/H:.6f}\n")
with open(f"{lbl_dir}/classes.txt", "w") as f:
    f.write("\n".join(CLASSES) + "\n")
print(sorted(os.listdir(img_dir)), sorted(os.listdir(lbl_dir)))
