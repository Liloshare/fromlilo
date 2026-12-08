from PIL import Image
import os
OUT = "/Users/lilo/fromlilo/public/showcase"; os.makedirs(OUT, exist_ok=True)
DJ = "/Users/lilo/Projects/donsejam/screenshots"
BR = "/Users/lilo/.hermes/cache/browser-use/workspace/local-b4f064ef3bb1c2d12ae852e717b8628d171d9c78a68178b753582bb600b9250c"
def phone(src, name, y0=0, h=1334, w_out=480):
    im = Image.open(src).convert("RGB")
    im = im.crop((0, y0, 750, min(y0 + h, im.height)))
    im = im.resize((w_out, round(im.height * w_out / 750)), Image.LANCZOS)
    im.save(f"{OUT}/{name}.webp", "WEBP", quality=84, method=6)
    print(name, im.size, os.path.getsize(f"{OUT}/{name}.webp"))
def desk(src, name, w_out=1100):
    im = Image.open(src).convert("RGB")
    im = im.resize((w_out, round(im.height * w_out / im.width)), Image.LANCZOS)
    im.save(f"{OUT}/{name}.webp", "WEBP", quality=84, method=6)
    print(name, im.size, os.path.getsize(f"{OUT}/{name}.webp"))
phone(f"{DJ}/home-v3.png", "dj-home")
phone(f"{DJ}/stats-375.png", "dj-goal", y0=1740)
phone(f"{DJ}/budget-sheet.png", "dj-budget")
phone(f"{DJ}/travel-payer.png", "dj-travel")
phone(f"{DJ}/fixed-autofill.png", "dj-fixed")
phone(f"{DJ}/settings-sheets-linked.png", "dj-sheets")
phone(f"{DJ}/login.png", "dj-login")
desk(f"{BR}/vqc_grid.png", "vqc-grid")
desk(f"{BR}/vqc_issue.png", "vqc-review")
desk(f"{BR}/vqc_detail.png", "vqc-issue")
desk(f"{BR}/vqc_bulk.png", "vqc-bulk")
desk(f"{BR}/vqc_doc.png", "vqc-doc")
