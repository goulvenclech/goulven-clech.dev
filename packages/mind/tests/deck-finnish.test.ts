import { describe, expect, it } from "vitest"
import attestationJson from "../data/fi/attestation.generated.json"
import reviewJson from "../data/fi/review.generated.json"
import settledJson from "../data/fi/settled.json"
import {
	allSentences,
	claimProblems,
	claimsOf,
	generatedExercises,
	unknownWords,
	type Attestation,
	type Claim,
	type Settled,
} from "../scripts/deck/checks"
import { grammarProblems } from "../scripts/deck/grammar"
import {
	pendingReviews,
	REVIEW_PASSES,
	type ReviewRecord,
} from "../scripts/deck/reviewItems"
import { TRAPS } from "../scripts/deck/traps"
import { clipTexts, compileDeck, parseDeckSources } from "$src/deck/compile"
import { openDeck } from "$src/deck/compiled"
import { CARD_TYPES } from "$src/deck/exercise"
import { finnishSources } from "$src/deck/finnish"

const attestation: Attestation = attestationJson
const settled: Settled = settledJson
const review: ReviewRecord = reviewJson

const sources = parseDeckSources(finnishSources)
const sentences = allSentences(sources)
const claims = claimsOf(sources)
const generated = generatedExercises(sources)

const claim = (change: Partial<Claim>): Claim => ({
	where: "test",
	lemma: "kauppa",
	form: "sg ine",
	answer: "kaupassa",
	opensSentence: false,
	...change,
})

describe("the Finnish deck", () => {
	it("gives every note its three cards", () => {
		const { entries, sentences: spoken } = clipTexts(sources.notes)
		const clips = Object.fromEntries(
			[...entries, ...spoken].map((text) => [text, "0123456789abcdef.m4a"]),
		)
		const deck = openDeck(
			compileDeck("fi", finnishSources, { voice: "test", clips }),
		)
		for (const { id } of deck.notes) {
			for (const type of CARD_TYPES) {
				expect(deck.exercises(id, type), `${id} ${type}`).not.toHaveLength(0)
			}
		}
	})

	it("uses only words Voikko knows", () => {
		expect(unknownWords(sentences, attestation, settled)).toEqual([])
	})

	it("declares forms every source agrees on", () => {
		expect(
			claims.flatMap((one) => claimProblems(one, attestation, settled)),
		).toEqual([])
	})

	it("agrees, negates and counts correctly", () => {
		expect(
			sentences.flatMap((sentence) => grammarProblems(sentence, attestation)),
		).toEqual([])
	})

	it("only settles forms it uses", () => {
		const used = new Set(claims.map((one) => `${one.lemma} ${one.form}`))
		expect(
			settled.forms.filter(({ lemma, form }) => !used.has(`${lemma} ${form}`)),
		).toEqual([])
	})

	it("never generates the same card twice", () => {
		const cards = generated.map(
			({ noteId, before, after }) => `${noteId}: ${before}…${after}`,
		)
		expect(new Set(cards).size).toBe(cards.length)
	})

	it("fits every variant in a log entry", () => {
		expect(generated.filter(({ variant }) => variant.length > 64)).toEqual([])
	})

	it.each(REVIEW_PASSES)("has passed its %s review", (pass) => {
		expect(pendingReviews(sources, review, pass).map(({ key }) => key)).toEqual(
			[],
		)
	})
})

describe("the checks on forms", () => {
	it.each(TRAPS)("know $about", ({ lemma, form, right, wrong }) => {
		const problemsWith = (answer: string) =>
			claimProblems(claim({ lemma, form, answer }), attestation, settled)
		expect(problemsWith(right)).toEqual([])
		for (const answer of wrong) {
			expect(problemsWith(answer), answer).not.toEqual([])
		}
	})

	it("refuse a word nobody has attested", () => {
		const text = { where: "test", fi: "Olen {Xyzzy}." }
		expect(unknownWords([text], attestation, settled)).not.toEqual([])
		expect(
			claimProblems(claim({ answer: "xyzzy" }), attestation, settled),
		).toEqual(["test: xyzzy as kauppa sg ine is not attested"])
	})

	const omena: Attestation = {
		tools: {},
		tokens: {
			omenoita: { voikko: ["omena|par pl"], omorfi: ["omena|par pl"] },
		},
		spellings: {},
		wiktionary: {},
	}
	const omenoita = claim({ lemma: "omena", form: "pl par", answer: "omenoita" })
	const unsettled: Settled = { tokens: [], lemmas: [], forms: [], language: [] }

	it("refuse an answer with a second right spelling", () => {
		expect(claimProblems(omenoita, omena, unsettled)).toEqual([])
		const spellings = { "omena|par pl": ["omenia", "omenoita"] }
		expect(
			claimProblems(omenoita, { ...omena, spellings }, unsettled),
		).toHaveLength(1)
	})

	it("refuse a form Wiktionary spells differently, unless it is settled", () => {
		const wiktionary = { "omena|par pl": ["omenia"] }
		const disputed = { ...omena, wiktionary }
		expect(claimProblems(omenoita, disputed, unsettled)).toHaveLength(1)
		const forms = [
			{ lemma: "omena", form: "pl par", answer: "omenoita", reason: "test" },
		]
		expect(claimProblems(omenoita, disputed, { ...unsettled, forms })).toEqual(
			[],
		)
	})
})

describe("the checks on sentences", () => {
	it.each(["Minä on väsynyt.", "En menen kotiin.", "Minulla on kaksi kahvi."])(
		"refuse %s",
		(fi) => {
			expect(grammarProblems({ where: "test", fi }, attestation)).toHaveLength(
				1,
			)
		},
	)

	it.each([
		"Minä olen väsynyt.",
		"En ole kotona.",
		"Ei, kiitos.",
		"Kello on kaksi.",
	])("accept %s", (fi) => {
		expect(grammarProblems({ where: "test", fi }, attestation)).toEqual([])
	})
})
