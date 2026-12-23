"""
Speak, encode and screen a list of texts, retrying with the engine's other
settings until one passes. Reads a JSON list of {file, text, spoken} on stdin,
writes the clips to a folder, and one JSON record per line:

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
from engine import ATTEMPTS, VOICE, synthesise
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


def _rank(record: dict) -> tuple:
    return record["passed"], record["agreement"], record["margin"]


def render(jobs: list[dict], folder: Path, attempts: int = ATTEMPTS) -> list[dict]:
    """The best record of each job; its clip is left in `folder`."""
    folder.mkdir(parents=True, exist_ok=True)
    best: dict[str, dict] = {}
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

            written = [
                [h.ctc, transcripts.get(path, "")] for h, path in zip(heard, paths)
            ]
            votes = [
                sum(wrote(said, job["spoken"]) for said in both)
                for job, both in zip(pending, written)
            ]
            split = [i for i, ok in enumerate(sound) if ok and votes[i] == 1]
            rulings = dict(zip(split, referee([clips[i] for i in split])))

            for i, (job, path, take, h) in enumerate(zip(pending, paths, takes, heard)):
                ruling = rulings.get(i, "")
                agreeing = votes[i] + wrote(ruling, job["spoken"])
                record = {
                    **job,
                    **take,
                    "ctc": h.ctc,
                    "whisper": written[i][1],
                    "referee": ruling,
                    "margin": h.margin,
                    "neighbour": h.neighbour,
                    "agreement": agreeing,
                    "passed": sound[i] and agreeing == 2,
                }
                previous = best.get(job["file"])
                if previous is None or _rank(record) > _rank(previous):
                    path.replace(folder / job["file"])
                    best[job["file"]] = record
                else:
                    path.unlink()
            pending = [job for job in pending if not best[job["file"]]["passed"]]
            print(
                f"attempt {attempt + 1}: {len(jobs) - len(pending)}/{len(jobs)} pass",
                file=sys.stderr,
                flush=True,
            )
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
