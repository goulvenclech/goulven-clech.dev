/**
 * A deck sentence marks its blank in place, `Olen {kaupassa}.`, so the answer
 * can never drift from the sentence it belongs to.
 */
export interface Cloze {
	before: string
	answer: string
	after: string
	/** The sentence as a reader sees it, without the marks. */
	plain: string
}

const MARKED = /^([^{}]*)\{([^{}]+)\}([^{}]*)$/

/** `null` unless the sentence holds exactly one non-empty marked blank. */
export function parseCloze(marked: string): Cloze | null {
	const match = MARKED.exec(marked)
	if (!match) return null
	const [, before, answer, after] = match
	return { before, answer, after, plain: `${before}${answer}${after}` }
}
