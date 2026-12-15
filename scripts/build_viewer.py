r"""Copy the N64 converter's output into docs/data/ for the viewer.

    python scripts\build_viewer.py            # from F:\Custom Robo Extract\conv_n64 (or CR_CONV_N64)

index.json, models/*.glb, tex/*.png and motions/*.json are copied, and the app icon is taken from the Battle Revolution
viewer's built data (CR_APP_ICON, default ..\custom-robo-viewer\docs\data\ui\app_icon.png) when it is there. docs/data is game-derived, gitignored and rebuilt from scratch on
every run. index.json gets a "build" stamp so the page refetches the models after a rebuild.
"""
import json
import os
import shutil
import time

SRC = os.environ.get("CR_CONV_N64", r"F:\Custom Robo Extract\conv_n64")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DST = os.path.join(ROOT, "docs", "data")
ICON = os.environ.get("CR_APP_ICON", os.path.join(os.path.dirname(ROOT), "custom-robo-viewer", "docs", "data", "ui", "app_icon.png"))


def main():
    with open(os.path.join(SRC, "index.json"), encoding="utf-8") as f:
        index = json.load(f)
    icon = None
    if os.path.isfile(ICON):
        with open(ICON, "rb") as f:
            icon = f.read()
    elif os.path.isfile(os.path.join(DST, "ui", "app_icon.png")):      # keep the one already built
        with open(os.path.join(DST, "ui", "app_icon.png"), "rb") as f:
            icon = f.read()
    if os.path.isdir(DST):
        shutil.rmtree(DST)
    os.makedirs(DST)
    if icon:
        os.makedirs(os.path.join(DST, "ui"))
        with open(os.path.join(DST, "ui", "app_icon.png"), "wb") as f:
            f.write(icon)
    n = 0
    for sub in ("models", "tex", "motions"):
        shutil.copytree(os.path.join(SRC, sub), os.path.join(DST, sub))
        n += len(os.listdir(os.path.join(DST, sub)))
    index["build"] = int(time.time())
    with open(os.path.join(DST, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, separators=(",", ":"))
    print("copied %d files to %s" % (n, DST))


if __name__ == "__main__":
    main()
