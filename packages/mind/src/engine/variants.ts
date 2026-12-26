import { sentenceOf, wordsAsked } from "$src/deck/blank"
import { isGrown, type Exercise } from "$src/deck/exercise"
import { hash } from "./hash"

export interface VariantHistory {
	key: string
	passes: number
	/** Every variant reviewed, oldest first. */
	variants: readonly string[]
}

/**
 * Reviews of the word alone before a listen card plays one of its sentences
 * again. A sentence takes twice the time of the word: one review in three
 * keeps the lesson's length, where every review would cost a tenth of the
 * words known after six months.
 */
export const WORDS_BETWEEN_SENTENCES = 2

/**
 * Each pass unlocks one more tier. Among what is unlocked, the least reviewed
 * variants come first, and the previous one is only repeated when the note has
 * no other: a locked tier opens early rather than ask the same thing twice.
 *
 * A listen card is first the word alone, then also its sentences. It opens no
 * tier early, and comes back to the word between two sentences.
 *
 * A gap card asks for more than its word one review in two, as much as is
 * open: at every review, the longer answers would cost new words. That turn
 * waits for a sentence left too far behind.
 */
export function chooseExercise(
	exercises: readonly Exercise[],
	history: VariantHistory,
): Exercise {
	if (exercises.length === 0) throw new Error(`no exercise for ${history.key}`)
	const [word, ...sentences] = exercises
	if (word.type !== "listen") return chooseTyped(exercises, history)
	const open = sentences.filter(({ tier }) => tier <= 1 + history.passes)
	const { variants } = history
	let wordsSince = 0
	while (variants.at(-1 - wordsSince) === word.variant) wordsSince++
	const isSentenceTurn = wordsSince >= WORDS_BETWEEN_SENTENCES
	return open.length > 0 && isSentenceTurn ? leastReviewed(open, history) : word
}

function chooseTyped(
	exercises: readonly Exercise[],
	history: VariantHistory,
): Exercise {
	const { passes, variants } = history
	const open = exercises
		.filter(isGrown)
		.filter(({ tier }) => tier <= 1 + passes)
	// In growing order: the last one of a sentence is its longest.
	const longest = new Map(
		open.map((blank) => [sentenceOf(blank.variant), blank]),
	)
	const isLongTurn =
		wordsAsked(variants.at(-1) ?? "") === 1 &&
		!isLastLeftBehind([...longest.keys()], variants)
	return longest.size > 0 && isLongTurn
		? leastReviewed([...longest.values()], history)
		: leastReviewed(oneWord(exercises), history)
}

/** Longer blanks a sentence may be short of before the others wait for it. */
const LONG_TURNS_BEHIND = 3

/**
 * Never asking a sentence twice in a row, two sentences would take one the
 * short turns and the other the long ones, for ever.
 */
function isLastLeftBehind(
	sentences: readonly string[],
	variants: readonly string[],
): boolean {
	const last = sentenceOf(variants.at(-1) ?? "")
	const longTurns = (sentence: string) =>
		variants.filter(
			(variant) => wordsAsked(variant) > 1 && sentenceOf(variant) === sentence,
		).length
	const others = sentences.filter((sentence) => sentence !== last)
	return (
		others.length > 0 &&
		sentences.includes(last) &&
		others.every(
			(other) => longTurns(other) >= longTurns(last) + LONG_TURNS_BEHIND,
		)
	)
}

/** On a listen card, whose first exercise is the word alone. */
export const isSentenceVariant = (
	[first]: readonly Exercise[],
	variant: string,
): boolean => first?.type === "listen" && variant !== first.variant

const oneWord = (exercises: readonly Exercise[]): Exercise[] =>
	exercises.filter((exercise) => !isGrown(exercise))

/**
 * What a failed card comes back as, in the same lesson: another variant,
 * never more than its word, and for a listen card the word alone.
 */
export function chooseRetry(
	exercises: readonly Exercise[],
	history: VariantHistory,
): Exercise {
	const [first] = exercises
	return first?.type === "listen"
		? first
		: leastReviewed(oneWord(exercises), history)
}

/** A sentence counts as reviewed whatever its blank held. */
function leastReviewed(
	exercises: readonly Exercise[],
	{ key, passes, variants }: VariantHistory,
): Exercise {
	const reviewed = variants.map(sentenceOf)
	const last = reviewed.at(-1)
	const others = exercises.filter(({ variant }) => sentenceOf(variant) !== last)
	const pool = others.length > 0 ? others : exercises
	const lowestTier = Math.min(...pool.map(({ tier }) => tier))
	const unlocked = Math.max(1 + passes, lowestTier)

	const counts = new Map<string, number>()
	for (const sentence of reviewed)
		counts.set(sentence, (counts.get(sentence) ?? 0) + 1)
	const open = pool
		.filter(({ tier }) => tier <= unlocked)
		.map((exercise) => ({
			exercise,
			count: counts.get(sentenceOf(exercise.variant)) ?? 0,
		}))
	const fewest = Math.min(...open.map(({ count }) => count))
	const candidates = open.filter(({ count }) => count === fewest)
	return candidates[hash(`${key}#${variants.length}`) % candidates.length]
		.exercise
}
