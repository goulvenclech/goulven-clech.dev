import { isWholeSentence, type Exercise } from "$src/deck/exercise"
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
 * A gap card asks for a whole sentence one review in two, once a tier of them
 * is open: writing one takes twice the time of a gap.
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
	const sentences = exercises.filter(isWholeSentence)
	const open = sentences.filter(({ tier }) => tier <= 1 + history.passes)
	const isNew = ({ variant }: Exercise) => !history.variants.includes(variant)
	const ready = open.filter(
		({ whole }) =>
			whole.given ||
			!open.some(
				(other) =>
					other.whole.gap === whole.gap && other.whole.given && isNew(other),
			),
	)
	const last = history.variants.at(-1)
	const isSentenceTurn = !sentences.some(({ variant }) => variant === last)
	return ready.length > 0 && isSentenceTurn
		? leastReviewed(ready, history)
		: leastReviewed(withoutSentences(exercises), history)
}

export function isSentenceVariant(
	exercises: readonly Exercise[],
	variant: string,
): boolean {
	const [first] = exercises
	if (first?.type === "listen") return variant !== first.variant
	return exercises.some(
		(exercise) => exercise.variant === variant && isWholeSentence(exercise),
	)
}

const withoutSentences = (exercises: readonly Exercise[]): Exercise[] =>
	exercises.filter((exercise) => !isWholeSentence(exercise))

/**
 * What a failed card comes back as, in the same lesson: another variant,
 * never a whole sentence, and for a listen card the word alone.
 */
export function chooseRetry(
	exercises: readonly Exercise[],
	history: VariantHistory,
): Exercise {
	const [first] = exercises
	return first?.type === "listen"
		? first
		: leastReviewed(withoutSentences(exercises), history)
}

function leastReviewed(
	exercises: readonly Exercise[],
	{ key, passes, variants }: VariantHistory,
): Exercise {
	const last = variants.at(-1)
	const others = exercises.filter(({ variant }) => variant !== last)
	const pool = others.length > 0 ? others : exercises
	const lowestTier = Math.min(...pool.map(({ tier }) => tier))
	const unlocked = Math.max(1 + passes, lowestTier)

	const counts = new Map<string, number>()
	for (const variant of variants)
		counts.set(variant, (counts.get(variant) ?? 0) + 1)
	const open = pool
		.filter(({ tier }) => tier <= unlocked)
		.map((exercise) => ({
			exercise,
			count: counts.get(exercise.variant) ?? 0,
		}))
	const fewest = Math.min(...open.map(({ count }) => count))
	const candidates = open.filter(({ count }) => count === fewest)
	return candidates[hash(`${key}#${variants.length}`) % candidates.length]
		.exercise
}
