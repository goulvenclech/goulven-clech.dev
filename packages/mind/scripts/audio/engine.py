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

from timing import PUNCTUATION, Segment, segments_of

VOICE = "fi_FI-harri-medium"
_REPO = "rhasspy/piper-voices"
_REVISION = "97f2183611472245675bc257b5849a85ad0e853e"
_FOLDER = "fi/fi_FI/harri/medium"
_SHA256 = "315cd970fc5e3dbae98998cbe9926527196c0a3ebdc7e02e21bd9e7325fd085b"

# The voice learned from read sentences and mistimes a word said on its own:
# bare "tuuli" comes out shorter than "tuli". Short texts are therefore spoken
# after a lead-in and cut out of it, at the pause its colon makes.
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
# After a pause the voice swallows some first consonants (ruoka, vuosi). These
# run straight into the text, so they come last: the abrupt start can sound like
# a consonant that is not there. None ends on a form that doubles the next one.
_RUNNING_LEAD_INS = (
    "Tässä lukee",
    "Hän huutaa",
    "Taulussa lukee",
    "Hän kirjoittaa",
    "Kyltissä lukee",
    "Lapsi toistaa",
    "Hän sanoo sanan",
    "Seuraavaksi tulee",
)
# What each attempt changes, as (lead-in, pace). Another lead-in moves the
# sound of a word far more than another pace does, so it is tried first.
_PAUSED = [(lead_in, 1.0) for lead_in in _LEAD_INS]
_RUNNING = [(lead_in, 1.0) for lead_in in _RUNNING_LEAD_INS]
_SHORT = _PAUSED + [(lead_in, 1.15) for lead_in in _LEAD_INS[:4]] + _RUNNING
_LONG = [("", pace) for pace in (1.0, 1.1, 1.2, 0.95)] + _PAUSED + _RUNNING
ATTEMPTS = len(_SHORT)


def is_running(attempt: int) -> bool:
    """Whether the clip was cut from the middle of a phrase."""
    return attempt >= ATTEMPTS - len(_RUNNING)


_SENTENCE_GAP_S = 0.3
_BEFORE_S = 0.04
_AFTER_S = 0.2
_CUT_FADE_S = 0.005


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


def _after_lead_in(lead_in: str, phonemes: list[str]) -> int:
    if lead_in.endswith(":"):
        return phonemes.index(":") + 1
    breaks = [i for i, phoneme in enumerate(phonemes) if phoneme == " "]
    return breaks[len(lead_in.split()) - 1] + 1 if lead_in else 0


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
    skip = _after_lead_in(lead_in, [p for p, _ in timeline])
    spoken = [
        i for i, (p, _) in enumerate(timeline) if i >= skip and p not in "^$_" + PUNCTUATION
    ]
    first, last = spoken[0], spoken[-1]
    start = sum(n for _, n in timeline[:first])
    end = sum(n for _, n in timeline[: last + 1])
    before, fade = int(_BEFORE_S * rate), int(_CUT_FADE_S * rate)
    samples = np.concatenate(audio)[: end + int(_AFTER_S * rate)]
    if lead_in and not lead_in.endswith(":"):
        samples[:start] = 0
        samples[start : start + fade] *= np.linspace(0, 1, fade)
    sounds = [
        (p, 1000 * n / rate) for p, n in timeline[first:] if p not in "^$_"
    ]
    return Take(
        samples=samples[max(0, start - before) :],
        rate=rate,
        phonemes="".join(p for p, _ in sounds),
        segments=segments_of(sounds),
    )
