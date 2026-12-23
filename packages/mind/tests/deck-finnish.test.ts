import { describe, expect, it } from "vitest"
import attestationJson from "../data/fi/attestation.generated.json"
import reviewJson from "../data/fi/review.generated.json"
import settledJson from "../data/fi/settled.json"
import {
	allSentences,
	claimComplaints,
	claimProblems,
	claimsOf,
	generatedExercises,
	unknownWords,
	type Attestation,
	type Claim,
	type Settled,
	type Source,
} from "../scripts/deck/checks"
import { grammarProblems } from "../scripts/deck/grammar"
import {
	pendingReviews,
	REVIEW_PASSES,
	reviewItems,
	type ReviewPass,
	type ReviewRecord,
} from "../scripts/deck/reviewItems"
import { TRAPS } from "../scripts/deck/traps"
import {
	clipTexts,
	clozeOf,
	compileDeck,
	parseDeckSources,
} from "$src/deck/compile"
import { openDeck } from "$src/deck/compiled"
import { CARD_TYPES } from "$src/deck/exercise"
import { finnishSources } from "$src/deck/finnish"

const attestation: Attestation = attestationJson
const settled = settledJson as Settled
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

	const trapClaims = TRAPS.map(({ lemma, form, right }) =>
		claim({ lemma, form, answer: right }),
	)
	it.each(settled.forms)(
		"overrules on $answer only the sources that object",
		({ lemma, form, answer, overrules }) => {
			const objecting = [...claims, ...trapClaims]
				.filter(
					(one) =>
						one.lemma === lemma &&
						one.form === form &&
						one.answer.toLowerCase() === answer.toLowerCase(),
				)
				.flatMap((one) => claimComplaints(one, attestation, settled))
				.map(({ source }) => source)
			expect(new Set(objecting)).toEqual(new Set(overrules))
		},
	)

	it("never asks the same blank twice on a card", () => {
		const fixed = sources.notes.flatMap(({ id, sentences }) =>
			sentences.map((sentence) => ({ noteId: id, ...clozeOf(sentence) })),
		)
		const cards = [...fixed, ...generated].map(
			({ noteId, before, after }) => `${noteId}: ${before}…${after}`,
		)
		expect(cards.filter((card, index) => cards.indexOf(card) < index)).toEqual(
			[],
		)
	})

	it("opens no card with its own entry as the example", () => {
		const repeated = sources.notes.filter(
			({ fi, sentences }) => clozeOf(sentences[0]).plain === fi,
		)
		expect(repeated.map(({ id }) => id)).toEqual([])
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

describe("the review record", () => {
	const approve = (pass: ReviewPass): Record<string, string> =>
		Object.fromEntries(
			reviewItems(sources, pass).map(({ key, hash }) => [key, hash]),
		)

	it("loses the approval of an edited note", () => {
		const [note, ...others] = sources.notes
		const edited = {
			...sources,
			notes: [{ ...note, fr: `${note.fr} (bis)` }, ...others],
		}
		const record = { finnish: {}, french: approve("french") }
		expect(pendingReviews(sources, record, "french")).toEqual([])
		expect(
			pendingReviews(edited, record, "french").map(({ key }) => key),
		).toEqual([note.id])
	})

	it("takes no approval from the other pass", () => {
		const record = { finnish: {}, french: approve("finnish") }
		expect(pendingReviews(sources, record, "french")).toHaveLength(
			reviewItems(sources, "french").length,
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
		spellings: { "omena|par pl": ["omenoita"] },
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

	it("refuse an answer nobody has checked for a second spelling", () => {
		const spellings = { "omena|par pl": [] }
		expect(
			claimProblems(omenoita, { ...omena, spellings }, unsettled),
		).toHaveLength(1)
		const wiktionary = { "omena|par pl": { omenoita: "agrees" } }
		expect(
			claimProblems(omenoita, { ...omena, spellings, wiktionary }, unsettled),
		).toEqual([])
	})

	it("refuse an inflected form declared uninflected", () => {
		const inflected = claim({ lemma: "lihaa", form: "inv", answer: "lihaa" })
		expect(claimProblems(inflected, attestation, unsettled)).toHaveLength(1)
	})

	it("refuse a form Wiktionary spells differently, unless it is settled", () => {
		const wiktionary = { "omena|par pl": { omenoita: "several" } }
		const disputed = { ...omena, wiktionary }
		expect(claimProblems(omenoita, disputed, unsettled)).toHaveLength(1)
		const overruling = (source: Source): Settled => ({
			...unsettled,
			forms: [
				{
					lemma: "omena",
					form: "pl par",
					answer: "omenoita",
					overrules: [source],
					reason: "test",
				},
			],
		})
		expect(claimProblems(omenoita, disputed, overruling("wiktionary"))).toEqual(
			[],
		)
		expect(
			claimProblems(omenoita, disputed, overruling("omorfi")),
		).toHaveLength(1)
	})
})

describe("the checks on sentences", () => {
	it.each([
		"Minä on väsynyt.",
		"En menen kotiin.",
		"Minulla on kaksi kahvi.",
		"Meidän koulu on iso.",
		"Hän ei puhua suomea.",
	])("refuse %s", (fi) => {
		expect(grammarProblems({ where: "test", fi }, attestation)).toHaveLength(1)
	})

	it.each([
		"Minä olen väsynyt.",
		"En ole kotona.",
		"Ei, kiitos.",
		"Ei koskaan.",
		"Minun täytyy mennä.",
		"Kello on kaksi.",
	])("accept %s", (fi) => {
		expect(grammarProblems({ where: "test", fi }, attestation)).toEqual([])
	})
})
