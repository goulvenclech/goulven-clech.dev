import { describe, expect, it } from "vitest"
import { audioManifestSchema } from "$src/deck/audioManifest"
import { compileDeck } from "$src/deck/compile"
import { openDeck, type CompiledDeck } from "$src/deck/compiled"
import { isWholeSentence, type SentenceExercise } from "$src/deck/exercise"
import { finnishSources } from "$src/deck/finnish"
import attestation from "../data/fi/attestation.generated.json"
import manifest from "../data/fi/audio.generated.json"

/** The Finnish pack as the browser gets it, after a trip through JSON. */
const compiled = JSON.parse(
	JSON.stringify(
		compileDeck(
			"fi",
			finnishSources,
			audioManifestSchema.parse(manifest),
			attestation.tokens,
		),
	),
) as CompiledDeck
const deck = openDeck(compiled)

function card(note: string, variant: string): SentenceExercise {
	const found = deck
		.exercises(note, "cloze")
		.filter(isWholeSentence)
		.find((exercise) => exercise.variant === variant)
	if (!found) throw new Error(`no sentence ${variant} for ${note}`)
	return found
}
const shop = card("kauppa", "words.s2")
const tired = card("olla", "whole.s1")
const judge = (typed: string, exercise = shop) => deck.judge(typed, exercise)

describe("the sentences of the pack to write whole", () => {
	it("come after the gaps of their note, from their words then from the English", () => {
		expect(shop).toMatchObject({
			tier: 3,
			before: "",
			answer: "Menen kauppaan tänään.",
			after: "",
			en: "I’m going to the shop today.",
			whole: {
				gap: "s2",
				word: "kauppaan",
				given: ["mennä", "kauppa", "tänään"],
			},
		})
		expect(shop).not.toHaveProperty("hint")
		const english = card("kauppa", "whole.s2")
		expect(english).toMatchObject({ tier: 4, answer: shop.answer })
		expect(english.whole).not.toHaveProperty("given")
		const gaps = deck.exercises("kauppa", "cloze").map(isWholeSentence)
		expect(gaps.indexOf(true)).toBeGreaterThan(gaps.lastIndexOf(false))
	})

	it("never give a name as the verb it could be", () => {
		// « Anna » is a name, and what `antaa` gives.
		const sentences = deck.notes.flatMap(({ id }) =>
			deck.exercises(id, "cloze").filter(isWholeSentence),
		)
		const named = sentences.filter(({ answer }) => / Anna\b/.test(answer))
		expect(named.length).toBeGreaterThan(5)
		for (const { answer, whole } of named)
			expect(whole.given ?? [], answer).not.toContain("antaa")
		expect(card("antaa", "words.s2")).toMatchObject({
			answer: "Anna minulle se kirja!",
			whole: { given: ["antaa", "minä", "se", "kirja"] },
		})
	})

	it("keep a form that the pack teaches as a word of its own", () => {
		// `missä` is a form of `mikä`, and an entry.
		for (const [note, variant] of [
			["missa", "words.s2"],
			["missa-vessa-on", "words.s2"],
			["vessa", "words.s1"],
		])
			expect(card(note, variant).whole.given, note).toContain("missä")
	})

	it("give a language in lower case, though the pack only asks for its country", () => {
		expect(card("vahan", "words.s1")).toMatchObject({
			answer: "Puhun vähän suomea.",
			whole: { given: ["puhua", "vähän", "suomi"] },
		})
		expect(card("puhua", "words.s1")).toMatchObject({
			answer: "Puhun ranskaa ja englantia.",
			whole: { given: ["puhua", "ranska", "ja", "englanti"] },
		})
	})

	it("give a word that never changes as it is, whatever it is filed under", () => {
		// One analyser files `tänne` under `täällä`.
		expect(card("jaada", "words.s2")).toMatchObject({
			answer: "Haluatko jäädä tänne?",
			whole: { given: ["haluta", "jäädä", "tänne"] },
		})
	})

	it("give a word as the pack files it where its sentences blank it", () => {
		// The analysers only read `hitaammin` as a form of `hidas`.
		expect(card("puhu-hitaammin", "words.s2")).toMatchObject({
			answer: "Puhu vähän hitaammin!",
			whole: { given: ["puhua", "vähän", "hitaasti"] },
		})
	})

	it("give no words when one of them may be two words of the pack", () => {
		// `Voin` is of `voida`, and of `voi`, butter.
		const unwell = deck
			.exercises("voin-huonosti", "cloze")
			.filter(isWholeSentence)
			.filter(({ answer }) => answer === "Voin tänään huonosti.")
		expect(unwell.map(({ variant }) => variant)).toEqual(["whole.s1"])
		expect(card("voida", "words.s3")).toMatchObject({
			answer: "En voi tulla tänään.",
			whole: { given: ["ei", "voida", "tulla", "tänään"] },
		})
	})

	it("give the card's own word as its note spells it", () => {
		const words = compiled.notes.filter(({ kind }) => kind === "word")
		for (const note of words)
			for (const { whole, answer } of deck
				.exercises(note.id, "cloze")
				.filter(isWholeSentence))
				if (whole.given) expect(whole.given, answer).toContain(note.fi)
	})

	it("never corrects another sentence of the pack that has the same English", () => {
		const prompt = (en: string) => en.replace(/\s*\([^)]*\)/g, "").toLowerCase()
		const sameEnglish = new Map<string, Set<string>>()
		for (const { sentences } of compiled.notes)
			for (const { before, answer, after, en } of sentences) {
				const finnish = sameEnglish.get(prompt(en)) ?? new Set()
				sameEnglish.set(prompt(en), finnish.add(`${before}${answer}${after}`))
			}
		const corrected = deck.notes
			.flatMap(({ id }) => deck.exercises(id, "cloze").filter(isWholeSentence))
			.flatMap((exercise) =>
				[...(sameEnglish.get(prompt(exercise.en)) ?? [])]
					.filter((fi) => fi !== exercise.answer)
					.filter((fi) =>
						["missed", "word"].includes(deck.judge(fi, exercise).verdict),
					)
					.map((fi) => `${exercise.en} / ${fi}`),
			)
		// The one pair that a « (singular) » tells apart.
		expect([...new Set(corrected)]).toEqual([
			"What is your (singular) name? / Mikä teidän nimenne on?",
		])
	})
})

describe("a sentence that was written", () => {
	it.each(["menen kauppaan tänään", "MENEN kauppaan, tänään!"])(
		"is right whatever its capitals and punctuation: %s",
		(typed) => {
			expect(judge(typed)).toEqual({ verdict: "exact" })
		},
	)

	it("is missed when nothing was written", () => {
		expect(judge("  ")).toEqual({ verdict: "missed", explanation: null })
	})

	it("is right with a subject pronoun more or less", () => {
		expect(judge("Minä menen kauppaan tänään")).toEqual({ verdict: "wording" })
		expect(tired.answer).toBe("Minä olen väsynyt.")
		expect(judge("Olen väsynyt", tired)).toEqual({ verdict: "wording" })
	})

	it("is right with a pronoun beside a verb spelled like another word", () => {
		// `etsin` is also a noun, `teet` the plural of `tee`.
		const seeking = card("tyo", "whole.s3")
		expect(seeking.answer).toBe("Etsin uutta työtä.")
		expect(judge("Minä etsin uutta työtä", seeking)).toEqual({
			verdict: "wording",
		})
		const tomorrow = card("tehda", "whole.s2")
		expect(tomorrow.answer).toBe("Mitä sinä teet huomenna?")
		expect(judge("Mitä teet huomenna?", tomorrow)).toEqual({
			verdict: "wording",
		})
		// The analysers file `seisot` under `seisoa`, which the pack does not ask.
		const standing = card("seista", "whole.s2")
		expect(standing.answer).toBe("Miksi sinä seisot siellä?")
		expect(judge("Miksi seisot siellä?", standing)).toEqual({
			verdict: "wording",
		})
	})

	it("takes a pronoun for optional only beside a verb that says it", () => {
		expect(judge("Sinä menen kauppaan tänään")).toEqual({
			verdict: "open",
			why: "sentence",
		})
		// `puhelin` is also a past of `puhella`, no word of the pack.
		const phone = card("uusi", "whole.s1")
		expect(phone.answer).toBe("Tämä puhelin on uusi.")
		expect(judge("Minä tämä puhelin on uusi", phone)).toEqual({
			verdict: "open",
			why: "sentence",
		})
		// An order names no subject.
		const give = card("antaa", "whole.s2")
		expect(give.answer).toBe("Anna minulle se kirja!")
		expect(judge("Sinä anna minulle se kirja", give)).toEqual({
			verdict: "open",
			why: "sentence",
		})
	})

	it.each([
		["Minä menen kauppaan", shop],
		["Minä menen tänään", shop],
		["Olen hyvin väsynyt", tired],
		["Olen väsynyt nyt", tired],
	])(
		"does not take a pronoun for the word left out or added: %s",
		(typed, exercise) => {
			expect(judge(typed, exercise)).toEqual({
				verdict: "open",
				why: "sentence",
			})
		},
	)

	it.each([
		["Mina olen väsynyt", tired],
		["Nyt olen väsynyt", tired],
		["Minä kauppaan tänään", shop],
		["Minä menen minä kauppaan tänään", shop],
		["Olen minä minä väsynyt", tired],
	])(
		"reads no slip in a pronoun, nor a pronoun as a slip: %s",
		(typed, exercise) => {
			expect(judge(typed, exercise)).toEqual({
				verdict: "open",
				why: "sentence",
			})
		},
	)

	const whole = (answer: string) => {
		const found = deck.notes
			.flatMap(({ id }) => deck.exercises(id, "cloze"))
			.filter(isWholeSentence)
			.find((exercise) => exercise.answer === answer)
		if (!found) throw new Error(`no sentence card for ${answer}`)
		return found
	}

	it.each([
		["Kuinka vanha sinä olet?", "How old are you?", "Kuinka vanha te olette"],
		["Kuinka vanha sinä olet?", "How old are you?", "Kuinka vanha olette"],
		// `teette` is no spelling the deck has.
		["Mitä teet tänään?", "What are you doing today?", "Mitä teette tänään"],
		["Voinko auttaa sinua?", "Can I help you?", "Voinko auttaa teitä"],
	])(
		"leaves a « you » to the learner where the English names none: %s",
		(answer, en, typed) => {
			const exercise = whole(answer)
			expect(exercise.en).toBe(en)
			expect(judge(typed, exercise)).toEqual({
				verdict: "open",
				why: "sentence",
			})
		},
	)

	it("corrects a « you » the English names", () => {
		const tea = card("haluta", "whole.s2")
		expect(tea).toMatchObject({
			answer: "Haluatko lisää teetä?",
			en: "Do you (singular) want some more tea?",
		})
		expect(judge("Haluatteko lisää teetä", tea)).toMatchObject({
			verdict: "missed",
			explanation: { fi: "haluatteko" },
		})
	})

	it.each([
		["Milloin juna lähtee?", "Koska juna lähtee"],
		["Sää on tänään huono.", "Ilma on tänään huono"],
		// Only `sää` lists the other.
		["Tänään on kaunis ilma.", "Tänään on kaunis sää"],
	])(
		"leaves a word the deck gives the same sense to the learner: %s",
		(answer, typed) => {
			expect(judge(typed, whole(answer))).toEqual({
				verdict: "open",
				why: "sentence",
			})
		},
	)

	it("marks a slip beside a pronoun the answer leaves out, and names the pronoun", () => {
		expect(judge("Minä menee kauppaan tänään")).toMatchObject({
			verdict: "word",
			slips: [{ typed: "menee", answer: "menen" }],
			pronouns: ["minä"],
		})
		expect(judge("Olla väsynyt", tired)).toMatchObject({
			verdict: "missed",
			pronouns: ["minä"],
		})
		expect(judge("Menee kauppaan tänään")).not.toHaveProperty("pronouns")
	})

	it("keeps the pronoun that « myös » bears on", () => {
		const too = card("myos", "whole.s1")
		expect(too.answer).toBe("Myös minä asun Helsingissä.")
		expect(judge("Myös asun Helsingissä", too)).toEqual({
			verdict: "open",
			why: "sentence",
		})
	})

	it("does not leave out the pronoun a card asks for", () => {
		const me = card("mina", "whole.s1")
		expect(me).toMatchObject({
			answer: "Minä olen Anna.",
			whole: { word: "Minä" },
		})
		expect(judge("Olen Anna", me)).toEqual({ verdict: "open", why: "sentence" })
	})

	it("leaves another order to the learner", () => {
		expect(judge("Menen tänään kauppaan.")).toEqual({
			verdict: "open",
			why: "order",
		})
		expect(judge("Olen minä väsynyt", tired)).toEqual({
			verdict: "open",
			why: "order",
		})
		expect(judge("Tänään minä menen kauppaan")).toEqual({
			verdict: "open",
			why: "order",
		})
	})

	it.each([
		"Käyn kaupassa tänään",
		"Menen kauppaan",
		"kauppaan",
		// Another order, and a slip on another word.
		"Menen tänään kaupaan",
	])("leaves another sentence to the learner: %s", (typed) => {
		expect(judge(typed)).toEqual({ verdict: "open", why: "sentence" })
	})

	it("passes when only another word than the card's is off, and says which", () => {
		expect(judge("Menee kauppaan tänään")).toEqual({
			verdict: "word",
			slips: [
				{
					typed: "menee",
					answer: "menen",
					explanation: {
						kind: "form",
						fi: "menee",
						typedForm: "the present hän form",
						answerForm: "the present minä form",
					},
				},
			],
		})
		expect(judge("Menen kauppaan tanaan")).toEqual({
			verdict: "word",
			slips: [{ typed: "tanaan", answer: "tänään", explanation: null }],
		})
	})

	it("reads each slip against the word written in its place", () => {
		const phone = card("uusi", "whole.s1")
		expect(judge("Tama puhelin om uusi", phone)).toMatchObject({
			verdict: "word",
			slips: [
				{ typed: "tama", answer: "tämä" },
				{ typed: "om", answer: "on" },
			],
		})
	})

	it("leaves a moved pronoun to the learner, with a slip or without", () => {
		const tomorrow = card("tehda", "whole.s2")
		expect(tomorrow.answer).toBe("Mitä sinä teet huomenna?")
		expect(judge("Mitä teet sinä huomenna", tomorrow)).toEqual({
			verdict: "open",
			why: "order",
		})
		expect(judge("Mitä teet sinä huomena", tomorrow)).toEqual({
			verdict: "open",
			why: "sentence",
		})
		expect(judge("Olen minä vasynyt", tired)).toEqual({
			verdict: "open",
			why: "sentence",
		})
	})

	it("leaves two words swapped to the learner, one of them misspelled", () => {
		const phone = card("uusi", "whole.s1")
		expect(judge("Puhelin tama on uusi", phone)).toEqual({
			verdict: "open",
			why: "sentence",
		})
	})

	it("reads a word written twice as a slip where it stands", () => {
		expect(judge("Kauppaan kauppaan tänään")).toMatchObject({
			verdict: "word",
			slips: [{ typed: "kauppaan", answer: "menen" }],
		})
		expect(judge("Menen kauppaan kauppaan")).toMatchObject({
			verdict: "word",
			slips: [{ typed: "kauppaan", answer: "tänään" }],
		})
		expect(judge("Menen menen tänään")).toMatchObject({ verdict: "missed" })
	})

	it("says nothing of a slip on a word the pack has no form of", () => {
		const opens = card("kymmenen", "whole.s2")
		expect(opens).toMatchObject({ answer: "Kauppa aukeaa kymmeneltä." })
		expect(judge("Kauppa aukea kymmeneltä", opens)).toEqual({
			verdict: "word",
			slips: [{ typed: "aukea", answer: "aukeaa", explanation: null }],
		})
	})

	it("says nothing of a slip on a word that may be two words of the pack", () => {
		// `Voin` is of `voida`, and of `voi`, butter.
		const unwell = card("voin-huonosti", "whole.s1")
		expect(unwell).toMatchObject({ answer: "Voin tänään huonosti." })
		expect(judge("Voit tänään huonosti", unwell)).toEqual({
			verdict: "word",
			slips: [{ typed: "voit", answer: "voin", explanation: null }],
		})
	})

	it("is missed when the card's word is, with the line a gap would get", () => {
		expect(judge("Menen kaupassa tänään")).toEqual({
			verdict: "missed",
			explanation: {
				kind: "form",
				fi: "kaupassa",
				typedForm: "the inessive (in)",
				answerForm: "the illative (into)",
			},
		})
		expect(judge("Menen kahvi tänään")).toEqual({
			verdict: "missed",
			explanation: { kind: "word", fi: "kahvi", en: "coffee" },
		})
		expect(judge("Menen kaupaan tänään")).toEqual({
			verdict: "missed",
			explanation: null,
		})
	})

	it("is missed when the verb of the card no longer agrees with its pronoun", () => {
		expect(judge("Minä olla väsynyt", tired)).toEqual({
			verdict: "missed",
			explanation: {
				kind: "form",
				fi: "olla",
				typedForm: "the basic form",
				answerForm: "the present minä form",
			},
		})
	})

	it("is missed when the verb of the card takes another person", () => {
		expect(judge("Olet väsynyt", tired)).toMatchObject({
			verdict: "missed",
			explanation: { fi: "olet" },
			pronouns: ["minä"],
		})
	})

	it.each([
		["Sinä olet väsynyt", tired],
		["Sinä menet kauppaan tänään", shop],
		["Me menemme kauppaan tänään", shop],
	])(
		"leaves another subject with its verb to the learner: %s",
		(typed, exercise) => {
			expect(judge(typed, exercise)).toEqual({
				verdict: "open",
				why: "sentence",
			})
		},
	)
})
