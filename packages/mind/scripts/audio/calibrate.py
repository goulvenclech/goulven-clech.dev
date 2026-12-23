"""
Measures the screen on `pilot.json` before it is trusted with the deck: how
often a right clip passes, and whether a wrong one can. For the second, every
attempt at one word of a minimal pair is checked against the other word, since
a deck text also gets every attempt to find one that passes. Leaves the clips
in a folder and the measures in a table.

    python calibrate.py <folder> <table.tsv>
"""

import csv
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from dataclasses import replace
from itertools import chain
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from encode import master, read_m4a, write_m4a
from engine import ATTEMPTS, is_running, synthesise
from finnish import wrote
from render import VOICES, render
from screen import MIN_MARGIN, hear, referee, whisper
from timing import Segment, mistimed

COLUMNS = (
    "said", "checked against", "verdict", "wav2vec2", "whisper", "referee",
    "margin", "nearest", "attempt", "sounds",
)  # fmt: skip


def _speak(text: str, attempt: int) -> tuple[np.ndarray, tuple[Segment, ...]]:
    take = synthesise(text, attempt)
    with TemporaryDirectory() as folder:
        path = Path(folder) / "clip.m4a"
        write_m4a(master(take.samples, take.rate), take.rate, path)
        return read_m4a(path), take.segments


def _timed_as(claimed: tuple[Segment, ...], said: tuple[Segment, ...]) -> tuple[Segment, ...]:
    """What was said, judged by the lengths of what is claimed."""
    if len(claimed) != len(said):
        return ()
    return tuple(replace(claim, ms=segment.ms) for claim, segment in zip(claimed, said))


def _right_clips(texts: list[str], folder: Path) -> list[tuple]:
    jobs = [
        {"file": f"{index:03}.m4a", "text": text, "spoken": text}
        for index, text in enumerate(texts)
    ]
    return [
        (
            record["text"], record["text"], "pass" if record["passed"] else "REFUSED",
            record["ctc"], record["whisper"], record["referee"],
            record["margin"], record["neighbour"], record["attempt"] + 1,
            ", ".join(record["misread"] + record["mistimed"]),
        )
        for record in render(jobs, folder)
    ]  # fmt: skip


def _wrong_clips(pairs: list[list[str]]) -> list[tuple]:
    """For each pair, both ways, the attempt that came closest to passing."""
    takes = [
        (said, claimed, attempt)
        for a, b in pairs
        for said, claimed in ((a, b), (b, a))
        for attempt in range(ATTEMPTS)
    ]
    spoken = sorted({(said, attempt) for said, _, attempt in takes})
    with ProcessPoolExecutor(VOICES) as voices:
        spoken_takes = dict(zip(spoken, voices.map(_speak, *zip(*spoken), chunksize=8)))
    clips = [spoken_takes[said, attempt][0] for said, _, attempt in takes]
    heard = hear(clips, [claimed for _, claimed, _ in takes])

    closest: dict[tuple[str, str], tuple] = {}
    ranks: dict[tuple[str, str], tuple] = {}
    cleared, voted = set(), set()
    for (said, claimed, attempt), clip, result in zip(takes, clips, heard):
        sounds = mistimed(
            claimed, _timed_as(spoken_takes[claimed, attempt][1], spoken_takes[said, attempt][1])
        )
        clear = result.margin >= MIN_MARGIN
        # Asked even when the timing already refuses, to measure each gate alone.
        whispered = whisper(clip) if clear else ""
        votes = wrote(result.ctc, claimed) + wrote(whispered, claimed)
        split = clear and votes == 1 and not is_running(attempt)
        ruling = referee([clip])[0] if split else ""
        votes += wrote(ruling, claimed)
        believed = clear and votes == 2
        passed = believed and not sounds
        row = (
            said, claimed, "MISSED" if passed else "refused", result.ctc, whispered, ruling,
            result.margin, result.neighbour, attempt + 1, ", ".join(sounds),
        )  # fmt: skip
        pair = (said, claimed)
        cleared |= {pair} if clear else set()
        voted |= {pair} if believed else set()
        rank = (passed, believed, result.margin)
        if pair not in closest or rank > ranks[pair]:
            closest[pair], ranks[pair] = row, rank
    print(
        f"wrong clips, timing aside: {len(cleared)} pairs clear the margin, "
        f"{len(voted)} of them win the vote"
    )
    return list(closest.values())


def main() -> None:
    folder, table = map(Path, sys.argv[1:])
    pilot = json.loads(Path(__file__).with_name("pilot.json").read_text())
    texts = list(dict.fromkeys([*chain.from_iterable(pilot["pairs"]), *pilot["others"]]))
    right = _right_clips(texts, folder)
    wrong = _wrong_clips(pilot["pairs"])

    with table.open("w", newline="") as file:
        csv.writer(file, "excel-tab", lineterminator="\n").writerows([COLUMNS, *right, *wrong])

    passed = [row for row in right if row[2] == "pass"]
    first = sum(row[8] == 1 for row in passed)
    split = sum(row[5] != "" for row in passed)
    refused = sum(row[2] == "refused" for row in wrong)
    print(
        f"right clips: {len(passed)}/{len(right)} pass, {first} at the first attempt, "
        f"{split} by the referee; "
        f"wrong clips: {refused}/{len(wrong)} pairs refused at all {ATTEMPTS} attempts, "
        f"closest margin {max(row[6] for row in wrong)}"
    )


if __name__ == "__main__":
    main()
