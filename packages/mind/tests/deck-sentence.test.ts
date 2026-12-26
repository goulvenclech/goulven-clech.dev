import { describe, expect, it } from "vitest"
import { audioManifestSchema } from "$src/deck/audioManifest"
import { compileDeck } from "$src/deck/compile"
import { openDeck, type CompiledDeck } from "$src/deck/compiled"
import {
	isGrown,
	isWholeSentence,
	type GrownExercise,
	type Passed,
} from "$src/deck/exercise"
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
/** Every word written and every gap filled: all the blanks there can be. */
const everything = compiled.notes.flatMap(({ id, sentences }): Passed[] => [
	{ note: id, type: "write", variant: "entry" },
	...sentences.map((sentence): Passed => ({
		note: id,
		type: "cloze",
		variant: sentence.id,
	})),
])
const deck = openDeck(compiled)
const learnt = deck.grownBy!(everything)
const blanks = compiled.notes.flatMap(({ id }) =>
	learnt.exercises(id, "cloze").filter(isGrown),
)

/** Any sentence of a note asked whole, or from one of its words to another. */
function card(
	note: string,
	sentence: string,
	first = 0,
	last = Infinity,
): GrownExercise {
	const { before, answer, after, en } = compiled.notes
		.find(({ id }) => id === note)!
		.sentences.find(({ id }) => id === sentence)!
	const words = `${before}${answer}${after}`.split(" ")
	const end = Math.min(last, words.length - 1)
	return {
		type: "cloze",
		noteId: note,
		variant: `${sentence}.${first}-${end}`,
		tier: 1,
		before: words
			.slice(0, first)
			.map((word) => `${word} `)
			.join(""),
		answer: words.slice(first, end + 1).join(" "),
		after: words
			.slice(end + 1)
			.map((word) => ` ${word}`)
			.join(""),
		en,
		own: answer,
	}
}
const shop = card("kauppa", "s2")
const tired = card("olla", "s1")
const judge = (typed: string, exercise = shop) => deck.judge(typed, exercise)

describe("the blanks of the pack", () => {
	it("come after the gaps of their note", () => {
		const grown = learnt.exercises("kauppa", "cloze")
		const { tier: _, ...whole } = shop
		expect(grown).toContainEqual(expect.objectContaining(whole))
		const isLong = grown.map(isGrown)
		expect(isLong.indexOf(true)).toBeGreaterThan(isLong.lastIndexOf(false))
	})

	it("take in nothing but names for someone who knows no word", () => {
		const first = compiled.notes.flatMap(({ id }) =>
			deck.exercises(id, "cloze").filter(isGrown),
		)
		for (const { answer, own, en } of first)
			for (const word of answer.replace(own, "").match(/\p{L}+/gu) ?? [])
				expect(en, answer).toContain(word)
	})

	it("read as the sentence, whatever they hold", () => {
		const sentences = new Set(
			compiled.notes.flatMap((note) =>
				note.sentences.map(
					({ before, answer, after }) => `${before}${answer}${after}`,
				),
			),
		)
		expect(blanks.length).toBeGreaterThan(4000)
		for (const { before, answer, after, own } of blanks) {
			expect(sentences).toContain(`${before}${answer}${after}`)
			expect(answer).toContain(own)
			expect(answer, "its ends").toBe(answer.trim())
		}
	})

	it("fit on a phone until they are the whole sentence", () => {
		for (const blank of blanks)
			if (!isWholeSentence(blank))
				expect(blank.answer.length, blank.answer).toBeLessThan(26)
	})

	it("ask most sentences whole in the end", () => {
		expect(blanks.filter(isWholeSentence).length).toBeGreaterThan(1300)
	})

	const wordsOf = (note: string, sentence: string) =>
		compiled.notes
			.find(({ id }) => id === note)!
			.sentences.find(({ id }) => id === sentence)!.words

	it("take in a name, and never read it as the verb it could be", () => {
		// « Anna » is a name, and what `antaa` gives.
		const named = compiled.notes
			.flatMap(({ sentences }) => sentences)
			.filter(
				({ before, answer, after, en }) =>
					/\bAnna\b/.test(`${before}${after}`) &&
					answer !== "Anna" &&
					/\bAnna\b/.test(en),
			)
		expect(named.length).toBeGreaterThan(5)
		for (const { words } of named) {
			expect(words).toContainEqual({})
			expect(words).not.toContainEqual(
				expect.objectContaining({ note: "antaa" }),
			)
		}
	})

	it("wait for the word and the form of what they take in", () => {
		expect(wordsOf("kauppa", "s2")).toEqual([
			{ note: "menna", forms: ["prs sg1"] },
			null,
			{ note: "tanaan" },
		])
	})

	it("keep giving a word that may be two words of the pack", () => {
		// `Voin` is of `voida`, and of `voi`, butter.
		for (const { before, words } of compiled.notes.flatMap(
			({ sentences }) => sentences,
		))
			if (/^(Voin|Voi) /.test(before)) expect(words[0], before).toBeNull()
	})

	it("never corrects another sentence of the pack that has the same English", () => {
		const prompt = (en: string) => en.replace(/\s*\([^)]*\)/g, "").toLowerCase()
		const sameEnglish = new Map<string, Set<string>>()
		for (const { sentences } of compiled.notes)
			for (const { before, answer, after, en } of sentences) {
				const finnish = sameEnglish.get(prompt(en)) ?? new Set()
				sameEnglish.set(prompt(en), finnish.add(`${before}${answer}${after}`))
			}
		const corrected = blanks.filter(isWholeSentence).flatMap((exercise) =>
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

describe("a blank that was filled", () => {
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
		const seeking = card("tyo", "s3")
		expect(seeking.answer).toBe("Etsin uutta työtä.")
		expect(judge("Minä etsin uutta työtä", seeking)).toEqual({
			verdict: "wording",
		})
		const tomorrow = card("tehda", "s2")
		expect(tomorrow.answer).toBe("Mitä sinä teet huomenna?")
		expect(judge("Mitä teet huomenna?", tomorrow)).toEqual({
			verdict: "wording",
		})
		// The analysers file `seisot` under `seisoa`, which the pack does not ask.
		const standing = card("seista", "s2")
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
		const phone = card("uusi", "s1")
		expect(phone.answer).toBe("Tämä puhelin on uusi.")
		expect(judge("Minä tämä puhelin on uusi", phone)).toEqual({
			verdict: "open",
			why: "sentence",
		})
		// An order names no subject.
		const give = card("antaa", "s2")
		expect(give.answer).toBe("Anna minulle se kirja!")
		expect(judge("Sinä anna minulle se kirja", give)).toEqual({
			verdict: "open",
			why: "sentence",
		})
	})

	it.each([
		["Olen hyvin väsynyt", tired],
		["Olen väsynyt nyt", tired],
	])("does not take a pronoun for the word added: %s", (typed, exercise) => {
		expect(judge(typed, exercise)).toEqual({
			verdict: "open",
			why: "sentence",
		})
	})

	it.each([
		["Mina olen väsynyt", tired],
		["Nyt olen väsynyt", tired],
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
		const [found] = compiled.notes.flatMap(({ id, sentences }) =>
			sentences
				.filter((one) => `${one.before}${one.answer}${one.after}` === answer)
				.map((sentence) => card(id, sentence.id)),
		)
		if (!found) throw new Error(`no sentence says ${answer}`)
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
		const tea = card("haluta", "s2")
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
		const too = card("myos", "s1")
		expect(too.answer).toBe("Myös minä asun Helsingissä.")
		// Left out, it is marked, where an optional one is another right wording.
		expect(judge("Myös asun Helsingissä", too)).toEqual({
			verdict: "word",
			slips: [],
		})
	})

	it("does not leave out the pronoun a card asks for", () => {
		const me = card("mina", "s1")
		expect(me).toMatchObject({
			answer: "Minä olen Anna.",
			own: "Minä",
		})
		expect(judge("Olen Anna", me)).toEqual({
			verdict: "missed",
			explanation: null,
		})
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
		// Another order, and a slip on another word.
		"Menen tänään kaupaan",
	])("leaves another sentence to the learner: %s", (typed) => {
		expect(judge(typed)).toEqual({ verdict: "open", why: "sentence" })
	})

	it.each([
		"Menen kauppaan",
		"kauppaan tänään",
		// However many are left out.
		"kauppaan",
	])(
		"passes when only other words than the card's are left out: %s",
		(typed) => {
			expect(judge(typed)).toEqual({ verdict: "word", slips: [] })
		},
	)

	it("spares the pronoun written beside a word left out", () => {
		for (const typed of ["Minä menen kauppaan", "Minä kauppaan tänään"])
			expect(judge(typed)).toEqual({
				verdict: "word",
				slips: [],
				pronouns: ["minä"],
			})
	})

	it.each(["Menen tänään", "tänään"])(
		"is missed when the card's word is left out: %s",
		(typed) => {
			expect(judge(typed)).toEqual({ verdict: "missed", explanation: null })
		},
	)

	it.each([
		["kaupassa", "menen kaupassa"],
		["kaupaan", "menen kaupaan"],
		// No letter with dots, and nearly every word off.
		["tanaan", "menee kauppan tanaan"],
	])(
		"is missed when the card's word is off, whatever else is: %s",
		(_, typed) => {
			expect(judge(typed)).toMatchObject({ verdict: "missed" })
		},
	)

	it("tells the form of the card's word beside a word left out", () => {
		expect(judge("menen kaupassa")).toMatchObject({
			explanation: { kind: "form", fi: "kaupassa" },
		})
	})

	it.each([
		["Menee kauppaan", "menee", "menen"],
		["kauppaan tanaan", "tanaan", "tänään"],
	])(
		"passes with a word left out and another one off: %s",
		(typed, slip, answer) => {
			expect(judge(typed)).toMatchObject({
				verdict: "word",
				slips: [{ typed: slip, answer }],
			})
		},
	)

	it("knows a short word from half of its letters", () => {
		expect(judge("pullo o tyhjä", card("pullo", "s1"))).toMatchObject({
			verdict: "word",
			slips: [{ typed: "o", answer: "on" }],
		})
	})

	it.each([
		"Käyn kauppaan",
		"Menen kahvia",
		"menen nyt kauppaan",
		"tänään kaupaan",
		"Sinä menet kauppaan",
	])("leaves a shorter sentence of other words to the learner: %s", (typed) => {
		expect(judge(typed)).toEqual({ verdict: "open", why: "sentence" })
	})

	describe("with given words around it", () => {
		/** « Menen ___ » of « Menen kauppaan tänään. », then « ___ tänään. » */
		const after = card("kauppa", "s2", 1, 2)
		const before = card("kauppa", "s2", 0, 1)

		it("is read within its sentence", () => {
			expect(before).toMatchObject({
				answer: "Menen kauppaan",
				after: " tänään.",
			})
			expect(judge("menen kauppaan", before)).toEqual({ verdict: "exact" })
			expect(judge("minä menen kauppaan", before)).toEqual({
				verdict: "wording",
			})
			expect(judge("kauppaan", before)).toEqual({ verdict: "word", slips: [] })
			expect(judge("menen kaupassa", before)).toMatchObject({
				verdict: "missed",
				explanation: { fi: "kaupassa" },
			})
			expect(judge("kauppaan menen", before)).toEqual({
				verdict: "open",
				why: "order",
			})
			expect(judge("menen nyt kauppaan", before)).toEqual({
				verdict: "open",
				why: "sentence",
			})
		})

		it("forgives the given words typed again", () => {
			expect(judge("menen kauppaan tänään", before)).toEqual({
				verdict: "exact",
			})
			expect(judge("Menen kauppaan tänään", after)).toEqual({
				verdict: "exact",
			})
			expect(judge("menen kaupassa tänään", before)).toMatchObject({
				verdict: "missed",
			})
			// Nothing but what the card already gives.
			expect(judge("menen", after)).toEqual({
				verdict: "missed",
				explanation: null,
			})
		})

		it("keeps a word of the answer that is also the given one beside it", () => {
			const twice = {
				...before,
				before: "Hei ",
				answer: "hei, Liisa",
				after: "!",
				own: "hei",
			}
			expect(judge("hei Liisa", twice)).toEqual({ verdict: "exact" })
			expect(judge("Hei hei, Liisa!", twice)).toEqual({ verdict: "exact" })
		})

		it("asks for a word the sentence holds twice only once", () => {
			const twice = card("hei-hei", "s1")
			expect(twice.answer).toBe("Hei hei, Liisa!")
			for (const typed of ["hei Liisa", "hei", "hei heei Liisa"])
				expect(judge(typed, twice), typed).toMatchObject({ verdict: "word" })
			expect(judge("Liisa", twice)).toMatchObject({ verdict: "missed" })
			// The one the card gives does not count.
			for (const typed of ["kaikki", "heu kaikki"])
				expect(judge(typed, card("hei-hei", "s2", 1, 2)), typed).toMatchObject({
					verdict: "missed",
				})
		})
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
		const phone = card("uusi", "s1")
		expect(judge("Tama puhelin om uusi", phone)).toMatchObject({
			verdict: "word",
			slips: [
				{ typed: "tama", answer: "tämä" },
				{ typed: "om", answer: "on" },
			],
		})
	})

	it("leaves a moved pronoun to the learner, with a slip or without", () => {
		const tomorrow = card("tehda", "s2")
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
		const phone = card("uusi", "s1")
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
		const opens = card("kymmenen", "s2")
		expect(opens).toMatchObject({ answer: "Kauppa aukeaa kymmeneltä." })
		expect(judge("Kauppa aukea kymmeneltä", opens)).toEqual({
			verdict: "word",
			slips: [{ typed: "aukea", answer: "aukeaa", explanation: null }],
		})
	})

	it("says nothing of a slip on a word that may be two words of the pack", () => {
		// `Voin` is of `voida`, and of `voi`, butter.
		const unwell = card("voin-huonosti", "s1")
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
