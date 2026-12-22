"""Rebuild the optional Intro webfont from the local TTF with Python + fontTools."""
from io import BytesIO
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "app/components/prototypes"
SHEET = SRC / "InfiniteNodeMapPrototype.module.css"
ORIGINAL = ROOT / "public/fonts/FZFWZhuZGDSHJW.TTF"
WEB = ORIGINAL.with_name("FZFWZhuZGDSHJW-intro.woff")


def css_ranges(codes):
    spans = []
    for code in codes:
        if spans and code == spans[-1][1] + 1:
            spans[-1][1] = code
        else:
            spans.append([code, code])
    items = [f"U+{a:04X}" + (f"-{b:04X}" if a != b else "") for a, b in spans]
    return ",\n    ".join(", ".join(items[i:i+11]) for i in range(0, len(items), 11))


def rebuild():
    source = TTFont(ORIGINAL, recalcTimestamp=False)
    cmap = source.getBestCmap()
    codes = sorted({ord(c) for file in ("IntroScene.tsx", "infiniteNodeMapSettings.ts")
                    for c in (SRC / file).read_text(encoding="utf8")
                    if ord(c) >= 0x3000 and ord(c) in cmap})
    if not codes:
        raise ValueError("No CJK text found in the Intro")
    options = subset.Options()
    options.name_IDs = options.name_languages = options.layout_features = ["*"]
    selection = subset.Subsetter(options=options)
    selection.populate(unicodes=codes)
    selection.subset(source)
    source.flavor = "woff"
    out = BytesIO()
    source.save(out)
    out.seek(0)
    if not set(codes).issubset(TTFont(out).getBestCmap()):
        raise ValueError("Incomplete coverage in webfont")
    css = SHEET.read_text(encoding="utf8")
    start = css.index("unicode-range:", css.index("/fonts/" + WEB.name))
    css = css[:start] + "unicode-range:\n    " + css_ranges(codes) + css[css.index(";", start):]
    WEB.write_bytes(out.getvalue())
    SHEET.write_text(css, encoding="utf8")
    print(f"{len(codes)} characters, {WEB.stat().st_size:,} bytes")


if __name__ == "__main__":
    rebuild()
