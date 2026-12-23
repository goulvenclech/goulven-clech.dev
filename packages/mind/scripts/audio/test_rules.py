import unittest

from finnish import length_neighbours, letters, misread, number_words, wrote
from timing import mistimed, segments_of


class Letters(unittest.TestCase):
    def test_drops_case_punctuation_and_spaces_but_keeps_every_length(self):
        self.assertEqual(letters("Hyvää yötä!"), "hyvääyötä")
        self.assertNotEqual(letters("tuli"), letters("tuuli"))


class Wrote(unittest.TestCase):
    def test_takes_digits_for_the_numeral_they_stand_for(self):
        self.assertTrue(wrote("Kello on 12", "Kello on kaksitoista."))

    def test_takes_either_spelling_of_the_same_sound(self):
        self.assertTrue(wrote("pitsan", "Pizzan!"))

    def test_refuses_a_transcript_one_letter_away(self):
        self.assertFalse(wrote("Tuuli.", "tuli"))


class NumberWords(unittest.TestCase):
    def test_spells_the_nominative(self):
        for number, word in {
            0: "nolla",
            10: "kymmenen",
            19: "yhdeksäntoista",
            21: "kaksikymmentäyksi",
            100: "sata",
            1985: "tuhatyhdeksänsataakahdeksankymmentäviisi",
        }.items():
            self.assertEqual(number_words(number), word)


class LengthNeighbours(unittest.TestCase):
    def test_reaches_both_members_of_a_minimal_pair(self):
        for short, long in (
            ("tuli", "tuuli"),
            ("tuli", "tulli"),
            ("tapan", "tapaan"),
            ("kansa", "kanssa"),
            ("arki", "arkki"),
        ):
            self.assertIn(long, length_neighbours(short))
            self.assertIn(short, length_neighbours(long))

    def test_never_contains_the_text(self):
        self.assertNotIn("kissa", length_neighbours("Kissa!"))

    def test_leaves_diphthongs_alone(self):
        self.assertEqual(length_neighbours("yö"), set())


class Misread(unittest.TestCase):
    def test_accepts_a_text_read_as_written(self):
        self.assertEqual(misread("tuuli", "tˈuːlɪ."), [])
        self.assertEqual(misread("kengät", "kˈeŋŋæt."), [])
        self.assertEqual(misread("shakki", "ʃˈakːɪ."), [])
        self.assertEqual(misread("Helsinki", "hˈelsɪŋkɪ."), [])

    def test_accepts_the_changes_finnish_leaves_unwritten(self):
        self.assertEqual(misread("en pidä", "em pˈidæ."), [])
        self.assertEqual(misread("eteenpäin", "ˈeteːmpˌæin."), [])
        self.assertEqual(misread("ole hyvä", "ˌoleh hˈyvæ."), [])
        self.assertEqual(misread("Tule tänne!", "tˈule tːˈænne!"), [])

    def test_reports_a_wrong_length_or_an_expanded_abbreviation(self):
        self.assertEqual(misread("tuuli", "tˈulɪ."), ["tuli"])
        self.assertEqual(misread("WC", "kˈaksoisveːsˌeː."), ["kaksoisveesee"])

    def test_reports_a_vowel_lengthened_at_a_word_break(self):
        self.assertEqual(misread("Hän tule ensin", "hæn tˈuleː ˈensɪn."), ["tulee"])

    def test_never_vouches_for_digits(self):
        self.assertEqual(misread("3. kerros", "kˈolme kˈerːos."), ["3"])


class Mistimed(unittest.TestCase):
    TUULI = [("t", 90), ("ˈ", 5), ("u", 100), ("ː", 80), ("l", 70), ("ɪ", 90), (".", 60)]

    def test_accepts_long_and_short_sounds_of_their_length(self):
        self.assertEqual(mistimed("tuuli", segments_of(self.TUULI)), [])

    def test_reports_a_long_vowel_held_short_and_a_short_consonant_held_long(self):
        sounds = [("t", 90), ("u", 30), ("ː", 28), ("l", 150), ("ɪ", 90), (".", 60)]
        self.assertEqual(mistimed("tuuli", segments_of(sounds)), ["uː 58 ms", "l 150 ms"])

    def test_measures_a_stop_or_s_after_a_sonorant(self):
        kanssa = [("k", 90), ("a", 90), ("n", 60), ("s", 40), ("s", 40), ("a", 90)]
        self.assertEqual(mistimed("kanssa", segments_of(kanssa)), ["ss 80 ms"])

    def test_leaves_diphthongs_and_other_clusters_to_the_acoustic_margin(self):
        sounds = [("k", 300), ("u", 300), ("o", 300), ("r", 300), ("v", 300), ("o", 90)]
        self.assertEqual([s.sound for s in segments_of(sounds)], ["o"])


if __name__ == "__main__":
    unittest.main()
