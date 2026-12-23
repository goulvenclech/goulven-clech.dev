"""From raw samples to the file the site serves, and back for the screen."""

import subprocess
import tempfile
from pathlib import Path

import numpy as np
import soundfile

_WINDOW_S = 0.01
_SILENCE_DB = -40.0
_LEAD_S = 0.04
_TAIL_S = 0.12
_FADE_S = 0.01
_TARGET_RMS_DB = -20.0
_PEAK_DB = -1.5


def _db(value: np.ndarray | float) -> np.ndarray | float:
    return 20 * np.log10(np.maximum(value, 1e-6))


def _window_rms(samples: np.ndarray, rate: int) -> np.ndarray:
    size = int(_WINDOW_S * rate)
    count = len(samples) // size
    return np.sqrt((samples[: count * size].reshape(count, size) ** 2).mean(axis=1))


def master(samples: np.ndarray, rate: int) -> np.ndarray:
    """
    Trim to a fixed margin, then level by the RMS of the voiced part. Broadcast
    loudness (BS.1770) gates on 400 ms blocks, longer than many single words.
    """
    size = int(_WINDOW_S * rate)
    rms = _window_rms(samples, rate)
    voiced = np.flatnonzero(_db(rms) > _db(rms.max()) + _SILENCE_DB)
    start = max(0, voiced[0] * size - int(_LEAD_S * rate))
    end = min(len(samples), (voiced[-1] + 1) * size + int(_TAIL_S * rate))
    clip = samples[start:end].astype(np.float32)

    fade = int(_FADE_S * rate)
    clip[:fade] *= np.linspace(0, 1, fade)
    clip[-fade:] *= np.linspace(1, 0, fade)

    active = rms[_db(rms) > _db(rms.max()) - 25]
    gain_db = _TARGET_RMS_DB - _db(float(np.sqrt((active**2).mean())))
    headroom_db = _PEAK_DB - _db(float(np.abs(clip).max()))
    return clip * 10 ** (min(gain_db, headroom_db) / 20)


def _afconvert(*arguments: str) -> None:
    subprocess.run(["afconvert", *arguments], check=True, capture_output=True)


def _tidy(path: Path) -> None:
    """
    Make the file depend on its sound alone: zero the creation dates, and drop
    the padding afconvert leaves before the audio (3 kB, a quarter of a word).
    """
    data = path.read_bytes()
    boxes, at = {}, 0
    while at < len(data):
        size = int.from_bytes(data[at : at + 4])
        boxes[data[at + 4 : at + 8]] = bytearray(data[at : at + size])
        at += size
    if list(boxes) != [b"ftyp", b"moov", b"free", b"mdat"]:
        raise RuntimeError(f"unexpected M4A layout in {path}: {list(boxes)}")

    index = boxes[b"moov"]
    for header in (b"mvhd", b"tkhd", b"mdhd"):
        dates = index.index(header) + 8
        index[dates : dates + 8] = bytes(8)
    table = index.index(b"stco") + 8
    for entry in range(int.from_bytes(index[table : table + 4])):
        offset = slice(table + 4 + 4 * entry, table + 8 + 4 * entry)
        index[offset] = (int.from_bytes(index[offset]) - len(boxes[b"free"])).to_bytes(4)
    path.write_bytes(boxes[b"ftyp"] + index + boxes[b"mdat"])


def write_m4a(samples: np.ndarray, rate: int, path: Path) -> None:
    with tempfile.TemporaryDirectory() as folder:
        wav = str(Path(folder) / "clip.wav")
        soundfile.write(wav, samples, rate, subtype="PCM_16")
        _afconvert("-f", "m4af", "-d", "aac", "-b", "48000", "-s", "0", wav, str(path))
    _tidy(path)


def read_m4a(path: Path, rate: int = 16_000) -> np.ndarray:
    with tempfile.TemporaryDirectory() as folder:
        wav = str(Path(folder) / "clip.wav")
        _afconvert("-f", "WAVE", "-d", f"LEF32@{rate}", str(path), wav)
        return soundfile.read(wav, dtype="float32")[0]
