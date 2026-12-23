"""How long the engine held each sound whose length can change the word."""

from dataclasses import dataclass

from finnish import letters, words

_VOWELS = "aeiouyæøɪʊ"
_UNSPOKEN = "ˈˌʲ"
PUNCTUATION = " .,:;!?"

# Milliseconds, (longest short sound, shortest long sound) by the kind of
# sound and whether it ends the clip. A short word on its own is spoken slower.
# In running speech the two overlap, so these limits only catch gross errors and
# the acoustic margin decides.
_SHORT_WORD = 8
_WORD_LIMITS = {
    ("vowel", False): (128, 135),
    ("vowel", True): (130, 150),
    ("consonant", False): (125, 140),
}
_PHRASE_LIMITS = {
    ("vowel", False): (118, 80),
    ("vowel", True): (140, 130),
    ("consonant", False): (110, 78),
}


@dataclass(frozen=True)
class Segment:
    sound: str
    kind: str  # "vowel" or "consonant"
    long: bool
    final: bool
    ms: float


def segments_of(sounds: list[tuple[str, float]]) -> tuple[Segment, ...]:
    """
    From (phoneme, ms) pairs, the sounds `finnish.length_neighbours` may double:
    vowels outside diphthongs, consonants between vowels, and "k", "p", "t" or
    "s" between a sonorant and a vowel (kansa, kanssa). The recogniser is weak on
    the last kind, so its timing matters most.
    """
    runs: list[list] = []
    for symbol, ms in sounds:
        if symbol in _UNSPOKEN:
            continue
        if runs and symbol not in PUNCTUATION and symbol in ("ː", runs[-1][0][0]):
            runs[-1][0] += symbol
            runs[-1][1] += ms
        else:
            runs.append([symbol, ms])

    found = []
    for index, (run, ms) in enumerate(runs):
        if run[0] in PUNCTUATION:
            continue
        before = runs[index - 1][0][0] if index else " "
        after = runs[index + 1][0][0] if index + 1 < len(runs) else "."
        beside_vowels = before in _VOWELS, after in _VOWELS
        if run[0] in _VOWELS and not any(beside_vowels):
            kind = "vowel"
        elif run[0] not in _VOWELS and (
            all(beside_vowels) or (before in "lmnrŋ" and run[0] in "kpst" and after in _VOWELS)
        ):
            kind = "consonant"
        else:
            continue
        found.append(Segment(run, kind, len(run) > 1, after in ".!?", round(ms)))
    return tuple(found)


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
