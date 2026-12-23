import unittest

from finnish import length_neighbours, letters, misread, number_words


class Letters(unittest.TestCase):
    def test_drops_case_punctuation_and_spaces_but_keeps_every_length(self):
        self.assertEqual(letters("Hyvää yötä!"), "hyvääyötä")
        self.assertNotEqual(letters("tuli"), letters("tuuli"))

    def test_reads_digits_as_words(self):
        self.assertEqual(letters("Kello on 12."), "kelloonkaksitoista")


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
        for short, long in (("tuli", "tuuli"), ("tuli", "tulli"), ("tapan", "tapaan")):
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
        self.assertEqual(misread("Helsinki", "hˈelsɪŋkɪ."), [])

    def test_accepts_unwritten_changes_at_a_word_break(self):
        self.assertEqual(misread("en pidä", "em pˈidæ."), [])
        self.assertEqual(misread("ole hyvä", "ˌoleh hˈyvæ."), [])
        self.assertEqual(misread("Tule tänne!", "tˈule tːˈænne!"), [])

    def test_reports_a_wrong_length_or_an_expanded_abbreviation(self):
        self.assertEqual(misread("tuuli", "tˈulɪ."), ["tuli"])
        self.assertEqual(misread("WC", "kˈaksoisveːsˌeː."), ["kaksoisveesee"])


if __name__ == "__main__":
    unittest.main()
