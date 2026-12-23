"""Finnish spelling, as the screen compares it: letters only, every length kept."""

import re

VOWELS = "aeiouyäöå"

_UNITS = (
    "nolla yksi kaksi kolme neljä viisi kuusi seitsemän kahdeksan yhdeksän kymmenen"
).split()

# How the phonemizer writes sounds whose Finnish letter differs.
_LETTER_OF = str.maketrans(
    {"æ": "ä", "ø": "ö", "ɪ": "i", "ʊ": "u", "ɡ": "g", "ŋ": "n", "ʃ": "sh"}
)
_SILENT = re.compile("[ˈˌʲ]")


def number_words(n: int) -> str:
    """The nominative numeral, written as one word."""
    if n <= 10:
        return _UNITS[n]
    if n < 20:
        return _UNITS[n - 10] + "toista"
    for size, one, many in ((1000, "tuhat", "tuhatta"), (100, "sata", "sataa"), (10, "", "kymmentä")):
        if n >= size:
            count, rest = divmod(n, size)
            head = one if count == 1 else number_words(count) + many
            return head + (number_words(rest) if rest else "")
    raise ValueError(n)


def words(text: str) -> list[str]:
    """
    Lower-case words, without punctuation or digits. "z" is written as it is
    said (pizza, pitsa), so that both spellings of one sound compare equal.
    """
    spelled = re.sub("zz?", "ts", re.sub(r"[\s–—-]+", " ", text.lower()))
    return re.sub(r"[^a-zåäö ]", "", spelled).split()


def letters(text: str) -> str:
    """Spaces go too: a recogniser's word breaks say nothing about pronunciation."""
    return "".join(words(text))


def wrote(transcript: str, text: str) -> bool:
    """Whether a recogniser wrote the text, letter for letter. It may use digits."""
    spelled = re.sub(
        r"\d+",
        lambda match: number_words(int(match[0])) if int(match[0]) < 1_000_000 else match[0],
        transcript,
    )
    return letters(spelled) == letters(text)


def _word_of_phonemes(word: str) -> str:
    word = re.sub("ŋŋ|ŋ(?=[lr])", "ng", word)
    return re.sub("(.)ː", r"\1\1", word.translate(_LETTER_OF))


def misread(text: str, phonemes: str) -> list[str]:
    """
    Words the phonemizer does not read as spelled. Finnish changes two sounds
    without writing it, and both are expected here: "n" before "p" becomes "m"
    (en pidä, eteenpäin), and some endings double the consonant that starts the
    next word (ole hyvä, tule tänne). Digits are always misread: "3." may be "kolme",
    "kolmas" or "kolmannessa", and the voice only knows the first.
    """
    if digits := re.findall(r"\d+", text):
        return digits
    written = [word.replace("np", "mp") for word in words(text)]
    spoken = [
        "".join(re.findall("[a-zåäö]", _word_of_phonemes(word)))
        for word in _SILENT.sub("", phonemes).split()
    ]
    spoken = [word for word in spoken if word]
    if len(written) != len(spoken):
        return [] if "".join(written) == "".join(spoken) else [" ".join(spoken)]

    found = []
    for index, (word, said) in enumerate(zip(written, spoken)):
        following = written[index + 1][0] if index + 1 < len(written) else ""
        allowed = {word}
        if following and following not in VOWELS:
            allowed.add(word + following)
        if word.endswith("n") and following == "p":
            allowed.add(word[:-1] + "m")
        if index and word[0] not in VOWELS:
            allowed |= {word[0] + form for form in allowed}
        if said not in allowed:
            found.append(said)
    return found


def length_neighbours(text: str) -> set[str]:
    """
    Every string one length away: each doubled letter halved, and each single
    letter doubled where Finnish allows the contrast. That is a vowel outside a
    diphthong, a consonant between vowels (tuli, tulli) and "k", "p", "t" or "s"
    between a sonorant and a vowel (kansa, kanssa).
    """
    source = " ".join(words(text))
    found = set()
    index = 0
    while index < len(source):
        letter = source[index]
        before = source[index - 1] if index else " "
        after = source[index + 1] if index + 1 < len(source) else " "
        if letter != " " and letter == after:
            found.add(source[:index] + source[index + 1 :])
            index += 2
            continue
        lone_vowel = letter in VOWELS and before not in VOWELS and after not in VOWELS
        consonant = (
            letter not in VOWELS + " dhjv"
            and after in VOWELS
            and (before in VOWELS or (before in "lmnr" and letter in "kpst"))
        )
        if lone_vowel or consonant:
            found.add(source[:index] + letter + source[index:])
        index += 1
    return found
