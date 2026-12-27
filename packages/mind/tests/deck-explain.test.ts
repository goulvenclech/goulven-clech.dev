import { describe, expect, it } from "vitest"
import { audioManifestSchema } from "$src/deck/audioManifest"
import { compileDeck } from "$src/deck/compile"
import { openDeck, type CompiledDeck } from "$src/deck/compiled"
import type { CardType, FinnishExercise } from "$src/deck/exercise"
import { finnishSources } from "$src/deck/finnish"
import { fold } from "$src/spelling"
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

function card(
	note: string,
	type: CardType,
	variant = "entry",
): FinnishExercise {
	const found = deck
		.exercises(note, type)
		.find((exercise) => exercise.variant === variant)
	if (!found) throw new Error(`no ${type} card ${variant} for ${note}`)
	return found
}
/** The line a correction would add, in the words of the pack. */
const explain = (typed: string, exercise: FinnishExercise) =>
	deck.explain(typed, exercise)

describe("another word of the pack", () => {
	it("is named with its meaning, on every kind of card", () => {
		const fire = { kind: "word", fi: "tuli", en: "fire (flames)" }
		expect(explain("tuli", card("tuuli", "write"))).toEqual(fire)
		expect(explain("Tuli.", card("tuuli", "listen"))).toEqual(fire)
		expect(explain("kahvi", card("kauppa", "cloze", "s2"))).toMatchObject({
			kind: "word",
			fi: "kahvi",
		})
	})

	it("is found among the words of a sentence that was heard", () => {
		const sentence = card("tuuli", "listen", "s1")
		expect(sentence).toMatchObject({ fi: "Tuuli on kylmä." })
		expect(explain("tuuli ei kylmä", sentence)).toMatchObject({
			kind: "word",
			fi: "ei",
		})
		expect(explain("tuuli on", sentence)).toBeNull()
	})

	it("is never a word of the sentence that was heard", () => {
		const sentence = card("tuuli", "listen", "s2")
		expect(sentence).toMatchObject({ fi: "Tänään ei ole tuulta." })
		for (const typed of [
			"tuuli",
			"tänään",
			"ei",
			"olla",
			"tuuli ei ole tänään",
		])
			expect(explain(typed, sentence), typed).toBeNull()
		expect(explain("kahvi", sentence)).toMatchObject({ fi: "kahvi" })
	})

	it("is not looked for in a form of that other word", () => {
		// `osti` is a form of `ostaa`, and one letter from `posti`.
		expect(explain("osti", card("posti", "write"))).toBeNull()
	})

	it("is not said of a form of the word that was asked", () => {
		// `voi` is butter, and also what `voida` gives.
		const can = card("voida", "cloze", "s2")
		expect(can).toMatchObject({ answer: "Voitko" })
		expect(explain("voi", can)).toBeNull()
	})
})

describe("another word that answers the card too", () => {
	it.each([
		// « Terve! » is a greeting: its own note only says healthy.
		["hei", "write", "entry", "terve"],
		["hei", "cloze", "s1", "terve"],
		["taytya", "write", "entry", "pitää"],
		["sanomalehti", "write", "entry", "lehti"],
		["melko", "cloze", "s1", "aika"],
		["milloin", "cloze", "s1", "koska"],
		["saa", "write", "entry", "ilma"],
		["ei-kesta", "write", "entry", "Ole hyvä."],
	] as const)(
		"is not said to mean something else: %s, %s %s, « %s »",
		(note, type, variant, typed) => {
			expect(explain(typed, card(note, type, variant))).toBeNull()
		},
	)

	it("keeps its own meaning on every other card", () => {
		expect(explain("terve", card("kiitos", "write"))).toMatchObject({
			fi: "terve",
			en: "healthy",
		})
	})

	it("is still named where the card plays the word it wants", () => {
		expect(explain("terve", card("hei", "listen"))).toMatchObject({
			fi: "terve",
		})
	})
})

describe("a word that is also another word's form", () => {
	it("is given no meaning in a gap, where it may be that form", () => {
		// « Anna tuli Tampereelle » is « Anna came to Tampere ».
		const gap = card("jaada", "cloze", "s3")
		expect(gap).toMatchObject({ answer: "jäi" })
		expect(explain("tuli", gap)).toBeNull()
		expect(explain("kahvi", gap)).toMatchObject({ fi: "kahvi" })
	})

	it("is given none in a sentence that was heard", () => {
		// `tuo` is « that », and « does not bring ».
		const sentence = card("tulla", "listen", "s3")
		expect(sentence).toMatchObject({ fi: "Pekka ei tule tänään." })
		expect(explain("Pekka ei tuo tänään", sentence)).toBeNull()
	})

	it("keeps its meaning where the card asks for a word alone", () => {
		expect(explain("tuli", card("tuuli", "listen"))).toMatchObject({
			fi: "tuli",
		})
	})

	it("is known as one even when the pack does not teach the other word", () => {
		// `koe` is a test, and what `kokea` gives.
		expect(compiled.forms.kokea).toEqual({ koe: "" })
	})
})

describe("a part of the expression that was asked", () => {
	it.each([
		["kuinka-vanha-olet", "write", "vanha"],
		["olen-toissa-pankissa", "write", "olen töissä"],
		["olen-toissa-pankissa", "listen", "olen töissä"],
	] as const)(
		"is an answer cut short, not another word: %s, %s",
		(note, type, typed) => {
			expect(explain(typed, card(note, type))).toBeNull()
		},
	)
})

describe("the dictionary word of an entry that is itself a form", () => {
	it.each([
		// The gap shows `mennä` in brackets, and wants « Mennään ».
		["mennaan-kotiin", "cloze", "s2", "mennä"],
		["apua", "cloze", "s1", "apu"],
		["apua", "write", "entry", "apu"],
		["mihin", "cloze", "s1", "mikä"],
		["tarvitsen-apua", "listen", "entry", "tarvitsen apu"],
	] as const)(
		"is not called another word: %s, %s %s, « %s »",
		(note, type, variant, typed) => {
			expect(explain(typed, card(note, type, variant))).toBeNull()
		},
	)

	it("leaves that entry a word of its own everywhere else", () => {
		expect(explain("mihin", card("kauppa", "cloze", "s2"))).toMatchObject({
			kind: "word",
			fi: "mihin",
		})
	})
})

describe("the right word in another form", () => {
	it("names both forms on a card that is written", () => {
		expect(explain("kaupassa", card("kauppa", "cloze", "s2"))).toEqual({
			kind: "form",
			fi: "kaupassa",
			typedForm: "the inessive (in)",
			answerForm: "the illative (into)",
		})
		expect(explain("Kauppaan", card("kauppa", "write"))).toEqual({
			kind: "form",
			fi: "kauppaan",
			typedForm: "the illative (into)",
			answerForm: "the basic form",
		})
	})

	it.each([
		["tampere", "Tampereessa"],
		["vantaa", "Vantaassa"],
		["rauma", "Raumassa"],
		["rovaniemi", "Rovaniemessä"],
		["seinajoki", "Seinäjoessa"],
	])(
		"names the place form %s does not take, with its capital",
		(town, typed) => {
			expect(explain(typed.toLowerCase(), card(town, "cloze", "s1"))).toEqual({
				kind: "form",
				fi: typed,
				typedForm: "the inessive (in)",
				answerForm: "the adessive",
			})
		},
	)

	it("says nothing of a form on a card that is heard", () => {
		expect(explain("kaupassa", card("kauppa", "listen"))).toBeNull()
		const sentence = card("tuuli", "listen", "s1")
		expect(explain("tuulta on kylmä", sentence)).toBeNull()
	})

	it("says nothing of a spelling the pack asks for as a word in itself", () => {
		// One analyser reads `missään` as a form of `mikä`: it is one of `mikään`.
		expect(explain("missään", card("mika", "write"))).toBeNull()
		expect(explain("missään", card("mika", "cloze", "s2"))).toBeNull()
	})

	it("says nothing when the spelling is more than one form", () => {
		// `voit` is « you can », and « butters » too.
		expect(explain("voit", card("voida", "cloze", "s2"))).toBeNull()
	})
})

describe("a form of another word than the one asked", () => {
	it.each([
		// `sinä` is also the essive of `se`, whose partitive is `sitä`.
		["sina", "write", "entry", "sitä"],
		["mina", "write", "entry", "mitä"],
		["kuusi", "write", "entry", "kuuta"],
		["kuusi", "write", "entry", "kuussa"],
		["tuo", "write", "entry", "toi"],
		["kaikki-hyvin", "cloze", "s2", "hyvää"],
		// The gap wants `ajan`, of `ajaa`: `aika` has that form too.
		["ajaa", "cloze", "s2", "aika"],
	] as const)(
		"is given no name: %s, %s %s, « %s »",
		(note, type, variant, typed) => {
			expect(explain(typed, card(note, type, variant))).toBeNull()
		},
	)
})

describe("the basic form", () => {
	it.each([
		["koti", "s2", "kotona"],
		["koti", "s1", "kotiin"],
	])(
		"is never said of a word that only does not inflect: %s %s, « %s »",
		(note, variant, typed) => {
			expect(explain(typed, card(note, "cloze", variant))).toBeNull()
		},
	)

	it.each([
		["me", "s3", "meillä", "the adessive", "the allative"],
		["me", "s1", "meitä", "the partitive", "the basic form"],
		["housut", "s2", "housut", "the basic form", "the partitive"],
	])(
		"is the plural of a word the dictionary gives in the plural: %s %s, « %s »",
		(note, variant, typed, typedForm, answerForm) => {
			expect(explain(typed, card(note, "cloze", variant))).toMatchObject({
				typedForm,
				answerForm,
			})
		},
	)
})

describe("every line about a form, across the pack", () => {
	const lemmasOf = new Map<string, string[]>()
	for (const [lemma, spellings] of Object.entries(compiled.forms))
		for (const spelling of Object.keys(spellings))
			lemmasOf.set(spelling, [...(lemmasOf.get(spelling) ?? []), lemma])
	/** Every spelling filed under a word the answer is a form of. */
	const relatives = (answer: string): string[] =>
		(lemmasOf.get(answer) ?? []).flatMap((lemma) =>
			Object.keys(compiled.forms[lemma]),
		)

	it("names forms of the word asked, and calls only that word basic", () => {
		let lines = 0
		for (const { id } of deck.notes)
			for (const type of ["write", "cloze"] as const)
				for (const exercise of deck.exercises(id, type)) {
					if (exercise.type === "listen") continue
					const answer = fold(exercise.answer)
					const hint = exercise.type === "cloze" ? exercise.hint : undefined
					const lemma = fold(hint ?? exercise.answer)
					for (const typed of relatives(answer)) {
						const line = explain(typed, exercise)
						if (line?.kind !== "form") continue
						lines++
						const where = `${id} ${type} ${exercise.variant} « ${typed} »`
						expect(compiled.forms[lemma]?.[typed], where).toBeTruthy()
						expect(line.typedForm, where).not.toBe(line.answerForm)
						if (line.typedForm === "the basic form")
							expect(typed, where).toBe(lemma)
						if (line.answerForm === "the basic form")
							expect(answer, where).toBe(lemma)
					}
				}
		// Not a vacuous pass: the pack has many such lines to give.
		expect(lines).toBeGreaterThan(500)
	})
})

describe("an answer with nothing certain to say", () => {
	it.each(["", "  ", "kauppa", "Kauppa.", "kaupa", "xyzzy", "tulen"])(
		"gets no line: « %s »",
		(typed) => {
			expect(explain(typed, card("kauppa", "write"))).toBeNull()
		},
	)

	it("gets none for a card of a note the pack does not have", () => {
		const stray = { ...card("kauppa", "write"), noteId: "nothing" }
		expect(explain("tuli", stray)).toBeNull()
	})
})

describe("the forms the pack carries", () => {
	it("stay a small part of what is downloaded", () => {
		const whole = JSON.stringify(compiled).length
		expect(JSON.stringify(compiled.forms).length).toBeLessThan(whole / 8)
	})

	it("name a spelling only when a single form is certain", () => {
		expect(compiled.forms.kauppa).toMatchObject({
			kauppa: "entry",
			kaupassa: "sg ine",
			kauppaan: "sg ill",
		})
		expect(compiled.forms.voida.voit).toBe("")
	})
})
