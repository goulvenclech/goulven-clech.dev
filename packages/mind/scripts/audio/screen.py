"""
The automatic screen (D15). Four independent questions about one clip:

- spelling: did the phonemizer read the text as written?
- timing: did the engine hold every long sound long and every short one short?
- length: does the acoustic model prefer the text to every string one length
  away? Forced alignment alone would stretch one "u" over "uu", so the target
  must win against its neighbours.
- letters: do two recognisers, never told the text, write it back?
"""

import json
import os
from dataclasses import dataclass
from functools import cache

import numpy as np

from engine import Segment
from finnish import length_neighbours, letters, words

_CTC = ("Finnish-NLP/wav2vec2-xlsr-1b-finnish-lm-v2", "779ba269387e99f73af3069141972ced8f0194b1")
_WHISPER = ("mlx-community/whisper-large-v3-mlx", "49e6aa286ad60c14352c404340ded53710378a11")
RATE = 16_000

# Nats by which the text must beat its best length neighbour. No clip checked
# against its minimal pair gets above 0 on the pilot (see pilot.tsv).
MIN_MARGIN = 3.0

# Milliseconds, (longest short sound, shortest long sound) by the kind of
# sound and whether it ends the clip. A short word on its own is spoken slower.
# In running speech the two overlap: these limits only catch gross errors,
# and the margin decides.
_SHORT_WORD = 8
_WORD_LIMITS = {
    ("vowel", False): (118, 135),
    ("vowel", True): (130, 150),
    ("consonant", False): (125, 140),
}
_PHRASE_LIMITS = {
    ("vowel", False): (118, 80),
    ("vowel", True): (140, 130),
    ("consonant", False): (110, 78),
}


@dataclass(frozen=True)
class Heard:
    ctc: str
    margin: float
    neighbour: str


def mistimed(text: str, segments: tuple[Segment, ...]) -> list[str]:
    alone = len(words(text)) == 1 and len(letters(text)) <= _SHORT_WORD
    limits = _WORD_LIMITS if alone else _PHRASE_LIMITS
    found = []
    for segment in segments:
        longest_short, shortest_long = limits[segment.kind, segment.final]
        wrong = segment.ms < shortest_long if segment.long else segment.ms > longest_short
        if wrong:
            found.append(f"{segment.sound} {segment.ms:.0f} ms")
    return found


def _padded(clip: np.ndarray) -> np.ndarray:
    silence = np.zeros(RATE // 2, np.float32)
    return np.concatenate([silence, clip, silence])


@cache
def _ctc_model():
    import torch
    from huggingface_hub import hf_hub_download
    from transformers import Wav2Vec2ForCTC

    with open(hf_hub_download(_CTC[0], "vocab.json", revision=_CTC[1])) as file:
        vocabulary = json.load(file)
    model = Wav2Vec2ForCTC.from_pretrained(_CTC[0], revision=_CTC[1], dtype=torch.float16)
    return model.to("mps").eval(), vocabulary


def _log_probabilities(clips: list[np.ndarray], batch_size: int = 32) -> list:
    import torch

    model, _ = _ctc_model()
    order = sorted(range(len(clips)), key=lambda index: len(clips[index]))
    found = [None] * len(clips)
    for at in range(0, len(order), batch_size):
        batch = order[at : at + batch_size]
        rows = [_padded(clips[index]) for index in batch]
        rows = [(row - row.mean()) / np.sqrt(row.var() + 1e-7) for row in rows]
        width = max(map(len, rows))
        inputs = torch.tensor(np.stack([np.pad(row, (0, width - len(row))) for row in rows]))
        mask = torch.tensor([[1] * len(row) + [0] * (width - len(row)) for row in rows])
        with torch.no_grad():
            logits = model(
                inputs.to(model.device, torch.float16), attention_mask=mask.to(model.device)
            ).logits
        scores = torch.log_softmax(logits.float(), -1).cpu()
        for row, index, score in zip(rows, batch, scores):
            found[index] = score[: model._get_feat_extract_output_lengths(len(row))]
    return found


def _likelihood(scores, text: str) -> float:
    import torch

    _, vocabulary = _ctc_model()
    target = torch.tensor([[vocabulary["|" if c == " " else c] for c in text]])
    return -torch.nn.functional.ctc_loss(
        scores[:, None],
        target,
        [scores.shape[0]],
        [target.shape[1]],
        blank=vocabulary["[PAD]"],
        reduction="sum",
    ).item()


def _greedy(scores) -> str:
    _, vocabulary = _ctc_model()
    symbols = {index: symbol for symbol, index in vocabulary.items()}
    best = scores.argmax(-1).unique_consecutive().tolist()
    written = "".join(symbols.get(index, "") for index in best if index != vocabulary["[PAD]"])
    return " ".join(written.replace("|", " ").split())


def hear(clips: list[np.ndarray], texts: list[str]) -> list[Heard]:
    """What the CTC model writes, and how clearly it hears the text's lengths."""
    found = []
    for scores, text in zip(_log_probabilities(clips), texts):
        target = " ".join(words(text))
        rivals = {rival: _likelihood(scores, rival) for rival in length_neighbours(text)}
        nearest = max(rivals, key=rivals.__getitem__, default="")
        margin = _likelihood(scores, target) - rivals[nearest] if rivals else 99.0
        found.append(Heard(_greedy(scores), round(min(margin, 99.0), 1), nearest))
    return found


@cache
def _whisper_model() -> str:
    from huggingface_hub import snapshot_download

    return snapshot_download(_WHISPER[0], revision=_WHISPER[1])


def whisper(clip: np.ndarray) -> str:
    import mlx_whisper

    result = mlx_whisper.transcribe(
        _padded(clip),
        path_or_hf_repo=_whisper_model(),
        language="fi",
        temperature=0.0,
        condition_on_previous_text=False,
        verbose=None,
    )
    return result["text"].strip()


def agreement(text: str, ctc: str, whispered: str) -> int:
    """How many of the two recognisers wrote the text back, letter for letter."""
    return sum(letters(heard) == letters(text) for heard in (ctc, whispered))
