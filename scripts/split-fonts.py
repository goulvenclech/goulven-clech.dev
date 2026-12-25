# /// script
# requires-python = ">=3.12"
# dependencies = ["fonttools[woff]==4.69.1"]
# ///
"""Splits the site's variable fonts in two files each, so a page downloads only the
characters it shows:

- `latin` holds the characters the site shows.
- `rest` holds the others, fetched only by a page that shows one of them.

Run from the repo root:

    uv run scripts/split-fonts.py
"""

import json
import tempfile
from copy import deepcopy
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

FONTS = Path("src/assets/fonts")

# No combining accent here: with one, browsers draw a letter only `rest` holds,
# like Č, from its base and a misplaced accent.
LATIN = (
    "U+0-FF U+131 U+14C-14D U+152-153 U+16A-16B U+2BB-2BC U+2C6 U+2DA U+2DC "
    "U+39B U+1D49 U+2000-206F U+2082 U+20AC U+2122 U+2190-2194 "
    "U+2212 U+2215 U+2264-2265 U+2500 U+2502 U+2514 U+251C U+261E U+26A0 "
    "U+270B-270C U+2713 U+2717"
).split()

# What our CSS turns on, on top of the features browsers apply by themselves.
FEATURES = (
    "c2sc clig dlig liga lnum onum pnum smcp ss01 ss02 ss03 ss04 ss05 swsh tnum"
).split()

# Axes to freeze, as no page moves them. Radon keeps `slnt`: Chromium slants an
# italic face through it, by itself.
FAMILIES = {
    "EB Garamond": {
        "EB_Garamond/EBGaramond-VariableFont_wght": {},
        "EB_Garamond/EBGaramond-Italic-VariableFont_wght": {},
    },
    "Monaspace Neon": {
        "Monaspace Neon/Monaspace Neon Var": {"wdth": 100, "slnt": 0},
        "Monaspace Radon/Monaspace Radon Var": {"wdth": 100},
    },
}

# From here up a gap can hold an emoji, and a declared character makes the
# browser fetch the file even when the face lacks it.
FIRST_EMOJI = 0x2300


def codepoints(ranges):
    for part in ranges:
        first, _, last = part.removeprefix("U+").partition("-")
        yield from range(int(first, 16), int(last or first, 16) + 1)


def to_ranges(characters, avoid):
    spans = []
    for character in sorted(characters):
        gap = range(spans[-1][1] + 1, character) if spans else None
        if gap is not None and (
            not gap or (character < FIRST_EMOJI and avoid.isdisjoint(gap))
        ):
            spans[-1][1] = character
        else:
            spans.append([character, character])
    return [f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in spans]


def freeze(font, axes):
    """Pins axes at their default, where every other master weighs nothing."""
    gvar = {
        glyph: [deepcopy(v) for v in variations if axes.keys().isdisjoint(v.axes)]
        for glyph, variations in font["gvar"].variations.items()
    }
    font = instancer.instantiateVariableFont(font, axes)
    # fontTools rounds the masters it keeps, which moves some points.
    font["gvar"].variations = gvar
    return font


def write_part(source, target, characters):
    subset.main(
        [
            str(source),
            f"--output-file={target}",
            "--flavor=woff2",
            f"--unicodes={','.join(f'{c:X}' for c in sorted(characters))}",
            f"--layout-features+={','.join(FEATURES)}",
            # Without them macOS renders text under 10px differently.
            "--glyph-names",
            # Monaspace's licence reserves its name for unmodified files.
            "--obfuscate-names",
            "--name-IDs=0,1,2,3,4,5,6,7,13,14",
        ]
    )
    print(f"{target}: {target.stat().st_size / 1000:.0f} kB")


def main():
    latin = set(codepoints(LATIN))
    ranges = {}
    with tempfile.TemporaryDirectory() as scratch:
        frozen = Path(scratch) / "frozen.ttf"
        for family, faces in FAMILIES.items():
            rest = set()
            for name, axes in faces.items():
                original = FONTS / f"{name}.woff2"
                font = TTFont(original, recalcTimestamp=False)
                if axes:
                    font = freeze(font, axes)
                font.flavor = None
                font.save(frozen)
                held = set(font.getBestCmap())
                write_part(frozen, FONTS / f"{name}.latin.woff2", held & latin)
                write_part(frozen, FONTS / f"{name}.rest.woff2", held - latin)
                rest |= held - latin
            ranges[family] = {"latin": LATIN, "rest": to_ranges(rest, latin)}
    split = {"features": FEATURES, "unicodeRanges": ranges}
    (FONTS / "split.json").write_text(json.dumps(split, indent="\t") + "\n")


main()
