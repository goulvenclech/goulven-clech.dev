"""
Measures the screen on `pilot.json` before it is trusted with the deck: how
often it accepts a right clip, and whether it refuses a clip checked against
its minimal pair. Leaves the clips in a folder and the measures in a table.

    python calibrate.py <folder> <table.tsv>
"""

import csv
import json
import sys
from itertools import chain
from pathlib import Path

from encode import read_m4a
from render import render
from screen import MIN_MARGIN, agreement, hear


COLUMNS = (
    "clip", "checked against", "verdict", "wav2vec2", "whisper",
    "margin", "nearest", "attempt", "sounds",
)  # fmt: skip


def main() -> None:
    folder, table = map(Path, sys.argv[1:])
    pilot = json.loads(Path(__file__).with_name("pilot.json").read_text())
    texts = list(dict.fromkeys([*chain.from_iterable(pilot["pairs"]), *pilot["others"]]))
    jobs = [
        {"file": f"{index:03}.m4a", "text": text, "spoken": text}
        for index, text in enumerate(texts)
    ]
    records = {record["text"]: record for record in render(jobs, folder)}
    rows = [
        (
            text, text, "pass" if record["passed"] else "REFUSED", record["ctc"], record["whisper"],
            record["margin"], record["neighbour"], record["attempt"] + 1,
            ", ".join(record["misread"] + record["mistimed"]),
        )
        for text, record in records.items()
    ]  # fmt: skip

    crossed = [pair for a, b in pilot["pairs"] for pair in ((a, b), (b, a))]
    clips = [read_m4a(folder / records[said]["file"]) for said, _ in crossed]
    heard = hear(clips, [claimed for _, claimed in crossed])
    missed = 0
    for (said, claimed), result in zip(crossed, heard):
        whispered = records[said]["whisper"]
        passed = result.margin >= MIN_MARGIN and agreement(claimed, result.ctc, whispered) > 0
        missed += passed
        rows.append((
            said, claimed, "MISSED" if passed else "refused", result.ctc, whispered,
            result.margin, result.neighbour, records[said]["attempt"] + 1, "",
        ))  # fmt: skip

    with table.open("w", newline="") as file:
        csv.writer(file, "excel-tab", lineterminator="\n").writerows([COLUMNS, *rows])

    passed = [record for record in records.values() if record["passed"]]
    both = sum(record["agreement"] == 2 for record in passed)
    print(
        f"right clips: {len(passed)}/{len(texts)} pass, {both} with both recognisers; "
        f"wrong clips: {len(crossed) - missed}/{len(crossed)} refused"
    )


if __name__ == "__main__":
    main()
