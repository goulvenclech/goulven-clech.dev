"""
The speech engine, behind `synthesise`. Another engine replaces this file: it
returns samples, and segments only if it knows how long it held each sound.
"""

import hashlib
import os
from dataclasses import dataclass
from functools import cache

import numpy as np
from huggingface_hub import hf_hub_download

VOICE = "fi_FI-harri-medium"
_REPO = "rhasspy/piper-voices"
_REVISION = "97f2183611472245675bc257b5849a85ad0e853e"
_FOLDER = "fi/fi_FI/harri/medium"
_SHA256 = "315cd970fc5e3dbae98998cbe9926527196c0a3ebdc7e02e21bd9e7325fd085b"

# The voice learned from read sentences and mistimes a word said on its own:
# bare "tuuli" comes out shorter than "tuli". Short texts are therefore spoken
# after a lead-in and cut out of it. Each lead-in ends with a colon, which is
# where the cut looks for the pause.
_LEAD_INS = (
    "Hän sanoi:",
    "Lapsi kysyi:",
    "Kuuntele tarkasti:",
    "Tämä on tärkeä sana:",
    "Hän sanoi sen näin:",
    "Ja nyt sanon:",
    "Opettaja sanoi:",
    "Toinen sana on:",
    "Me sanomme:",
    "Sana on:",
    "Hän sanoi hiljaa:",
    "Seuraava sana on:",
)
# What each attempt changes, as (lead-in, pace). Another lead-in moves the
# sound of a word far more than another pace does, so it is tried first.
_SHORT = [(lead_in, 1.0) for lead_in in _LEAD_INS] + [
    (lead_in, 1.15) for lead_in in _LEAD_INS[:4]
]
_LONG = [("", pace) for pace in (1.0, 1.1, 1.2, 0.95)] + _SHORT[:-4]
ATTEMPTS = len(_SHORT)

_VOWELS = "aeiouyæøɪʊ"
_STRESS = "ˈˌʲ"
_PUNCTUATION = " .,:;!?"
_SENTENCE_GAP_S = 0.3


@dataclass(frozen=True)
class Segment:
    """One sound whose length can change the word."""

    sound: str
    kind: str  # "vowel" or "consonant"
    long: bool
    final: bool
    ms: float


@dataclass(frozen=True)
class Take:
    samples: np.ndarray
    rate: int
    phonemes: str
    segments: tuple[Segment, ...]


@cache
def _voice():
    from piper_tts import PiperVoice

    model = hf_hub_download(_REPO, f"{_FOLDER}/{VOICE}.onnx", revision=_REVISION)
    config = hf_hub_download(_REPO, f"{_FOLDER}/{VOICE}.onnx.json", revision=_REVISION)
    with open(model, "rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != _SHA256:
            raise RuntimeError(f"{os.path.basename(model)} is not the pinned voice")
    return PiperVoice.load(model, config, include_alignments=True)


def _segments(sounds: list[tuple[str, float]]) -> tuple[Segment, ...]:
    """Merge length marks and doubled symbols, keep the sounds that contrast."""
    runs: list[list] = []
    for symbol, ms in sounds:
        if symbol in _STRESS:
            continue
        if runs and symbol not in _PUNCTUATION and symbol in ("ː", runs[-1][0][0]):
            runs[-1][0] += symbol
            runs[-1][1] += ms
        else:
            runs.append([symbol, ms])

    found = []
    for index, (run, ms) in enumerate(runs):
        if run[0] in _PUNCTUATION:
            continue
        before = runs[index - 1][0][0] if index else " "
        after = runs[index + 1][0][0] if index + 1 < len(runs) else "."
        in_vowels = before in _VOWELS, after in _VOWELS
        if run[0] in _VOWELS and not any(in_vowels):
            kind = "vowel"
        elif run[0] not in _VOWELS and all(in_vowels):
            kind = "consonant"
        else:
            continue
        found.append(Segment(run, kind, len(run) > 1, after in ".!?", round(ms)))
    return tuple(found)


def synthesise(text: str, attempt: int = 0) -> Take:
    """Deterministic: the noise is off, so an attempt always sounds the same."""
    from piper_tts.config import SynthesisConfig

    voice = _voice()
    rate = voice.config.sample_rate
    lead_in, pace = (_SHORT if len(text.split()) <= 2 else _LONG)[attempt]
    sentence = text if text[-1] in ".!?" else f"{text}."
    settings = SynthesisConfig(length_scale=pace, noise_scale=0.0, noise_w_scale=0.0)

    audio: list[np.ndarray] = []
    timeline: list[tuple[str, int]] = []
    for chunk in voice.synthesize(f"{lead_in} {sentence}".strip(), settings, True):
        if chunk.phoneme_alignments is None:
            raise RuntimeError(f"no alignment for {text!r}")
        if audio:
            gap = int(_SENTENCE_GAP_S * rate)
            audio.append(np.zeros(gap, np.float32))
            timeline.append((" ", gap))
        audio.append(chunk.audio_float_array)
        timeline += [(a.phoneme, a.num_samples) for a in chunk.phoneme_alignments]

    # Drop the lead-in, then the padding around the text.
    skip = next(i for i, (p, _) in enumerate(timeline) if p == ":") + 1 if lead_in else 0
    spoken = [
        i for i, (p, _) in enumerate(timeline) if i >= skip and p not in "^$_" + _PUNCTUATION
    ]
    first, last = spoken[0], spoken[-1]
    start = sum(n for _, n in timeline[:first])
    end = sum(n for _, n in timeline[: last + 1])
    samples = np.concatenate(audio)
    before, after = int(0.04 * rate), int(0.2 * rate)
    sounds = [
        (p, 1000 * n / rate) for p, n in timeline[first:] if p not in "^$_"
    ]
    return Take(
        samples=samples[max(0, start - before) : end + after],
        rate=rate,
        phonemes="".join(p for p, _ in sounds),
        segments=_segments(sounds),
    )
