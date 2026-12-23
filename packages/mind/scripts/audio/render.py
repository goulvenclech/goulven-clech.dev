"""
Speak, encode and screen a list of texts, retrying with the engine's other
settings until both recognisers write it back. Only a text they never agree on
goes to the referee, with its best attempt after a pause. Reads a JSON list of
{file, text, spoken} on stdin, writes the clips to a folder, and one JSON record
per line:

    python render.py <voice> <folder> <records.jsonl> < jobs.json

`spoken` is what the voice is given and the screen expects: the text itself,
unless spelling hides the pronunciation ("WC").
"""

import hashlib
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from encode import master, read_m4a, write_m4a
from engine import ATTEMPTS, VOICE, is_running, synthesise
from finnish import misread, wrote
from screen import MIN_MARGIN, hear, referee, whisper
from timing import mistimed

VOICES = 6
WHISPERS = 3


def _speak(job: dict, attempt: int, path: Path) -> dict:
    take = synthesise(job["spoken"], attempt)
    clip = master(take.samples, take.rate)
    write_m4a(clip, take.rate, path)
    return {
        "attempt": attempt,
        "ms": round(1000 * len(clip) / take.rate),
        "misread": misread(job["spoken"], take.phonemes),
        "mistimed": mistimed(job["spoken"], take.segments),
    }


def _transcribe(path: Path) -> str:
    return whisper(read_m4a(path))


def render(jobs: list[dict], folder: Path, attempts: int = ATTEMPTS) -> list[dict]:
    """The best record of each job; its clip is left in `folder`."""
    folder.mkdir(parents=True, exist_ok=True)
    best: dict[str, dict] = {}
    ranks: dict[str, tuple] = {}
    pending = jobs
    with (
        ProcessPoolExecutor(VOICES) as voices,
        ProcessPoolExecutor(WHISPERS) as whispers,
    ):
        for attempt in range(attempts):
            if not pending:
                break
            paths = [folder / f"{job['file']}.{attempt}.m4a" for job in pending]
            takes = list(
                voices.map(_speak, pending, [attempt] * len(pending), paths, chunksize=4)
            )
            clips = list(voices.map(read_m4a, paths, chunksize=8))
            heard = hear(clips, [job["spoken"] for job in pending])
            sound = [
                not take["misread"] and not take["mistimed"] and h.margin >= MIN_MARGIN
                for take, h in zip(takes, heard)
            ]
            # Whisper is the slow one: only a clip that could pass is worth it.
            worth = [path for path, ok in zip(paths, sound) if ok]
            transcripts = dict(zip(worth, whispers.map(_transcribe, worth, chunksize=2)))

            for job, path, take, h, ok in zip(pending, paths, takes, heard, sound):
                whispered = transcripts.get(path, "")
                votes = wrote(h.ctc, job["spoken"]) + wrote(whispered, job["spoken"])
                record = {
                    **job,
                    **take,
                    "ctc": h.ctc,
                    "whisper": whispered,
                    "referee": "",
                    "margin": h.margin,
                    "neighbour": h.neighbour,
                    "agreement": votes,
                    "passed": ok and votes == 2,
                }
                # A running cut can sound like an extra first consonant ("uin",
                # "kuin"), so one doubt about it is enough.
                trusted = ok and (votes == 2 or not is_running(attempt))
                rank = (trusted, votes, h.margin)
                if job["file"] not in best or rank > ranks[job["file"]]:
                    path.replace(folder / job["file"])
                    best[job["file"]] = record
                    ranks[job["file"]] = rank
                else:
                    path.unlink()
            pending = [job for job in pending if not best[job["file"]]["passed"]]
            print(
                f"attempt {attempt + 1}: {len(jobs) - len(pending)}/{len(jobs)} pass",
                file=sys.stderr,
                flush=True,
            )

    split = [file for file, (trusted, votes, _) in ranks.items() if trusted and votes == 1]
    for file, ruling in zip(split, referee([read_m4a(folder / file) for file in split])):
        record = best[file]
        record["referee"] = ruling
        record["agreement"] += wrote(ruling, record["spoken"])
        record["passed"] = record["agreement"] == 2

    for file, record in best.items():
        record["sha256"] = hashlib.sha256((folder / file).read_bytes()).hexdigest()
    return [best[job["file"]] for job in jobs]


if __name__ == "__main__":
    voice, *paths = sys.argv[1:]
    if voice != VOICE:
        raise SystemExit(f"clips are named after {voice}, but the engine speaks {VOICE}")
    folder, output = map(Path, paths)
    records = render(json.load(sys.stdin), folder)
    with output.open("w") as file:
        for record in records:
            file.write(json.dumps(record, ensure_ascii=False) + "\n")
