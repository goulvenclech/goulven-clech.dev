"""
The acoustic half of the screen (D15). It listens to the encoded file and asks:

- length: does a Finnish CTC model prefer the text to every string one length
  away? Forced alignment alone would stretch one "u" over "uu", so the text
  must win against its neighbours.
- letters: do that model and Whisper, never told the text, write it back? When
  no attempt satisfies both, a third model settles it. It is a wav2vec2 too, so
  its agreement with the first weighs less than Whisper's.

The other half never listens: `finnish.misread` checks what the voice was about
to say, and `timing.mistimed` how long it held each sound.
"""

import json
from dataclasses import dataclass
from functools import cache

import numpy as np

from finnish import length_neighbours, words

_CTC = ("Finnish-NLP/wav2vec2-xlsr-1b-finnish-lm-v2", "779ba269387e99f73af3069141972ced8f0194b1")
_REFEREE = (
    "Finnish-NLP/wav2vec2-large-uralic-voxpopuli-v2-finnish",
    "72cda0634358fb4cb11da6c09cea9fad6f0cf073",
)
_WHISPER = ("mlx-community/whisper-large-v3-mlx", "49e6aa286ad60c14352c404340ded53710378a11")
RATE = 16_000

# Nats by which the text must beat its best length neighbour. In `pilot.tsv` some
# wrong clips score higher than some right ones, so no value separates them:
# the timing and the letters have to agree too.
MIN_MARGIN = 3.0


@dataclass(frozen=True)
class Heard:
    ctc: str
    margin: float
    neighbour: str


def _padded(clip: np.ndarray) -> np.ndarray:
    silence = np.zeros(RATE // 2, np.float32)
    return np.concatenate([silence, clip, silence])


@cache
def _ctc_model(source: tuple[str, str]):
    import torch
    from huggingface_hub import hf_hub_download
    from transformers import Wav2Vec2ForCTC

    with open(hf_hub_download(source[0], "vocab.json", revision=source[1])) as file:
        vocabulary = json.load(file)
    model = Wav2Vec2ForCTC.from_pretrained(source[0], revision=source[1], dtype=torch.float16)
    return model.to("mps").eval(), vocabulary


def _log_probabilities(clips: list[np.ndarray], source=_CTC, batch_size: int = 32) -> list:
    import torch

    model, _ = _ctc_model(source)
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

    _, vocabulary = _ctc_model(_CTC)
    target = torch.tensor([[vocabulary["|" if c == " " else c] for c in text]])
    return -torch.nn.functional.ctc_loss(
        scores[:, None],
        target,
        [scores.shape[0]],
        [target.shape[1]],
        blank=vocabulary["[PAD]"],
        reduction="sum",
    ).item()


def _greedy(scores, source=_CTC) -> str:
    _, vocabulary = _ctc_model(source)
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


def referee(clips: list[np.ndarray]) -> list[str]:
    return [_greedy(scores, _REFEREE) for scores in _log_probabilities(clips, _REFEREE)]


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
