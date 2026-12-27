import { spawnSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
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
	sameAnswers,
	samePrompts,
	unknownWords,
	type Attestation,
	type Claim,
	type Settled,
	type Source,
} from "../scripts/deck/checks"
import { unpinnedPrompts } from "../scripts/deck/english"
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
import { addDays } from "$src/dates"
import { finnishCards } from "$src/client/finnishCards"
import { finnishSources } from "$src/deck/finnish"
import {
	continueSession,
	gradeAnswer,
	replayLog,
	startSession,
	submitAnswer,
} from "$src/engine"
import { CARDS_BETWEEN } from "$src/engine/order"
import { cardKey } from "$src/engine/progress"
import { DAILY_NEW_CARDS } from "$src/engine/queue"
import { chooseExercise } from "$src/engine/variants"
import type { ReviewEntry } from "$src/log/schema"
import { review, uuid } from "./helpers/log"

const attestation: Attestation = attestationJson
const settled = settledJson as Settled
const readings: ReviewRecord = reviewJson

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
	const texts = clipTexts(sources)
	const clips = Object.fromEntries(
		[...texts.entries, ...texts.sentences].map((text) => [
			text,
			"0123456789abcdef.m4a",
		]),
	)
	const deck = openDeck(
		compileDeck("fi", finnishSources, { voice: "test", clips }),
	)

	const cards = deck.notes.flatMap(({ id, types }) =>
		types.map((type) => ({
			key: cardKey(deck.id, id, type),
			type,
			exercises: deck.exercises(id, type),
		})),
	)

	it("has an exercise for every card", () => {
		expect(cards.filter(({ exercises }) => exercises.length === 0)).toEqual([])
	})

	it("asks for being in a town and for going there, and never for its name", () => {
		const towns = sources.notes.filter(({ en }) => en.endsWith("(city)"))
		expect(towns).not.toEqual([])
		for (const { id, cards, sentences } of towns) {
			expect(cards, id).toEqual(["find", "cloze"])
			expect(
				[
					["sg ine", "sg ill"],
					["sg ade", "sg all"],
				],
				id,
			).toContainEqual(sentences.map(({ form }) => form))
		}
	})

	it("shows on the map a town once learned by ear, and keeps the dates of its gap", () => {
		const words = deck.notes.slice(0, 12)
		const tampere = deck.notes.find(({ id }) => id === "tampere")!
		const log = [
			...words.map(({ id }) =>
				review("2027-01-20", { note: id, type: "listen", variant: "entry" }),
			),
			review("2027-01-30", {
				note: "tampere",
				type: "listen",
				variant: "entry",
			}),
			review("2027-01-31", { note: "tampere", type: "cloze", variant: "s1" }),
		]
		const progress = replayLog(log)
		const stepsOn = (today: string) =>
			startSession({
				deck: { ...deck, notes: [...words, tampere], grownBy: undefined },
				progress,
				today,
			}).steps.map(
				({ kind, exercise }) => `${kind} ${exercise.noteId} ${exercise.type}`,
			)
		const { dueDay } = progress.tracks.get(cardKey("fi", "tampere", "cloze"))!

		const before = stepsOn(addDays(dueDay, -1))
		const shown = before.indexOf("learn tampere find")
		expect(shown).toBeGreaterThanOrEqual(0)
		expect(before.indexOf("test tampere find") - shown).toBeGreaterThan(
			CARDS_BETWEEN,
		)
		const onDueDay = stepsOn(dueDay).filter((step) => step.includes("tampere"))
		expect(onDueDay).toEqual(["test tampere cloze"])
	})

	it("serves each of its photos, credited beside them and never named after the answer", () => {
		const folder = new URL("../public/pictures/fi/", import.meta.url)
		const credits = readFileSync(new URL("LICENSE.txt", folder), "utf8")
		const files = sources.pictures.map(({ file }) => file)
		expect(files).not.toEqual([])
		expect(readdirSync(folder).toSorted()).toEqual(
			["LICENSE.txt", ...files].toSorted(),
		)
		expect(credits.match(/^\S+\.webp$/gm)?.toSorted()).toEqual(files.toSorted())
		for (const { note, alt } of sources.pictures) {
			const { fi } = sources.notes.find(({ id }) => id === note)!
			for (const word of fi.toLowerCase().split(" "))
				expect(alt.toLowerCase(), note).not.toContain(word)
		}
	})

	it("fills ten lessons of the engine", () => {
		const log: ReviewEntry[] = []
		for (let day = 1; day <= 10; day++) {
			const today = `2027-01-${String(day).padStart(2, "0")}`
			let session = startSession({ deck, progress: replayLog(log), today })
			while (session.phase.kind !== "done") {
				const { kind, exercise } = session.phase
				if (kind !== "test") {
					session = continueSession(session)
					continue
				}
				const stamp = {
					id: uuid(log.length),
					at: `${today}T08:00:00.000Z`,
					day: today,
				}
				const { session: next, entry } =
					exercise.type === "listen"
						? gradeAnswer(session, { grade: "good", stamp })
						: submitAnswer(session, {
								typed: exercise.answer,
								stamp,
								judge: finnishCards(deck).judge,
							})
				log.push(entry)
				session = next
			}
		}
		const played = new Set(log.map(({ note, type }) => `${note}:${type}`))
		expect(played.size).toBe(10 * DAILY_NEW_CARDS)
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

	it("says which you it means where the answer depends on it", () => {
		expect(unpinnedPrompts(sources, attestation)).toEqual([])
	})

	it.each([
		[
			"a verb",
			{ fi: "Mitä {teet}?", en: "What are you doing?", form: "prs sg2" },
		],
		[
			"an ending",
			{
				fi: "Missä {avaimesi} on?",
				en: "Where is your key?",
				form: "sg nom poss2sg",
			},
		],
	])("wants a you pinned in %s", (_case, change) => {
		const [note, ...others] = sources.notes
		const [sentence, ...rest] = note.sentences
		const withYou = (en: string) => ({
			...sources,
			notes: [
				{ ...note, sentences: [{ ...sentence, ...change, en }, ...rest] },
				...others,
			],
		})
		const problems = (en: string) => unpinnedPrompts(withYou(en), attestation)
		expect(problems(change.en)).toHaveLength(1)
		expect(problems(`${change.en} (plural)`)).toHaveLength(1)
		expect(problems(`${change.en} (singular)`)).toEqual([])
	})

	it.each(["Avaa ikkuna!", "Hei, odota hetki!", "Voitko auttaa?"])(
		"wants a you pinned in %s",
		(fi) => {
			const note = {
				...sources.notes[0],
				kind: "expression" as const,
				fi,
				en: "Now",
			}
			expect(
				unpinnedPrompts(
					{ ...sources, notes: [note], patterns: [] },
					attestation,
				),
			).toHaveLength(1)
		},
	)

	it("takes a word that only looks like an order for what it is", () => {
		const note = {
			...sources.notes[0],
			kind: "expression" as const,
			fi: "Pala kakkua.",
			en: "A piece of cake.",
		}
		expect(
			unpinnedPrompts({ ...sources, notes: [note], patterns: [] }, attestation),
		).toEqual([])
	})

	it("gives no two notes the same entry for the app", () => {
		expect(sameAnswers(sources.notes, ({ fi }) => fi)).toEqual([])
	})

	it("gives no two notes the same prompt for the app", () => {
		expect(samePrompts(sources.notes)).toEqual([])
	})

	it("compares answers as the app does", () => {
		const texts = ["Kiitos!", "tuli", "tuuli", "kiitos", "väri", "vari"]
		expect(sameAnswers(texts, (text) => text)).toEqual([["Kiitos!", "kiitos"]])
	})

	it.each([
		["a cue on the first only", "two words", undefined, 1],
		["a cue on the second only", undefined, "two words", 1],
		["the same cue", "two words", "two words", 1],
		["two cues", "two words", "one word", 0],
	])("judges notes that share their English with %s", (_case, a, b, same) => {
		const [note] = sources.notes
		const notes = [
			{ ...note, en: "Of course!", cue: a },
			{ ...note, en: "of course", cue: b },
		]
		expect(samePrompts(notes)).toHaveLength(same)
	})

	it("opens every card on its easiest exercise", () => {
		const first = cards.map(({ key, exercises }) =>
			chooseExercise(exercises, { key, passes: 0, variants: [] }),
		)
		expect(first.filter(({ tier }) => tier !== 1)).toEqual([])
	})

	it("brings a failed gap back on another sentence", () => {
		const repeated = cards
			.filter(({ type }) => type === "cloze")
			.filter(({ key, exercises }) => {
				const failed = chooseExercise(exercises, {
					key,
					passes: 0,
					variants: [],
				})
				const next = chooseExercise(exercises, {
					key,
					passes: 0,
					variants: [failed.variant],
				})
				return next.variant === failed.variant
			})
		expect(repeated.map(({ key }) => key)).toEqual([])
	})

	it("never asks the same blank twice on a card", () => {
		const fixed = sources.notes.flatMap(({ id, sentences }) =>
			sentences.map((sentence) => ({ noteId: id, ...clozeOf(sentence) })),
		)
		const asked = [...fixed, ...generated].map(
			({ noteId, before, after }) => `${noteId}: ${before}…${after}`,
		)
		expect(asked.filter((card, index) => asked.indexOf(card) < index)).toEqual(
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
		expect(
			pendingReviews(sources, readings, pass).map(({ key }) => key),
		).toEqual([])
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
			notes: [{ ...note, en: `${note.en} (again)` }, ...others],
		}
		const record = { finnish: {}, english: approve("english") }
		expect(pendingReviews(sources, record, "english")).toEqual([])
		expect(
			pendingReviews(edited, record, "english").map(({ key }) => key),
		).toEqual([note.id])
	})

	it("keeps the approval of the Finnish when only the English changes", () => {
		const [note, ...others] = sources.notes
		const edited = {
			...sources,
			notes: [{ ...note, en: `${note.en} (again)` }, ...others],
		}
		const record = { finnish: approve("finnish"), english: {} }
		expect(pendingReviews(edited, record, "finnish")).toEqual([])
	})

	it("takes no approval from the other pass", () => {
		const record = { finnish: {}, english: approve("finnish") }
		expect(pendingReviews(sources, record, "english")).toHaveLength(
			reviewItems(sources, "english").length,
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

// The tests reach these files through the bundler, which knows the `$src`
// alias. `deck:attest` and `deck:review` run them under Node, which does not.
describe("the deck's scripts, under Node", () => {
	it.each(["checks", "english", "grammar", "reviewItems"])(
		"load %s with all it imports",
		(script) => {
			const file = fileURLToPath(
				new URL(`../scripts/deck/${script}.ts`, import.meta.url),
			)
			const run = spawnSync(
				process.execPath,
				["--input-type=module", "-e", `await import(${JSON.stringify(file)})`],
				{ encoding: "utf8" },
			)
			expect(run.status, run.stderr).toBe(0)
		},
	)
})
