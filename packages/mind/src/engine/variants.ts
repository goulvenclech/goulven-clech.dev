import type { Exercise } from "$src/deck/exercise"

export interface VariantHistory {
	key: string
	passes: number
	/** Every variant reviewed, oldest first. */
	variants: readonly string[]
}

/** FNV-1a: spreads neighbouring cards over different variants. */
function hash(text: string): number {
	let value = 0x811c9dc5
	for (let index = 0; index < text.length; index++)
		value = Math.imul(value ^ text.charCodeAt(index), 0x01000193)
	return value >>> 0
}

/**
 * Each pass unlocks one more tier. Among what is unlocked, the least reviewed
 * variants come first, and the previous one is only repeated when the note has
 * no other: a locked tier opens early rather than ask the same thing twice.
 */
export function chooseExercise(
	exercises: readonly Exercise[],
	{ key, passes, variants }: VariantHistory,
): Exercise {
	if (exercises.length === 0) throw new Error(`no exercise for ${key}`)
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
