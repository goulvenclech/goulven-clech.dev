/** Where a text starts to wrap: big answers sooner than prompts. */
export const ANSWER_LINE = 16
/** A sentence with a blank, which also needs room for the marks. */
export const SENTENCE_LINE = 20
const PROMPT_LINE = 22

const SHORT = 9
const TWO_LINES = 43

/** A word, a phrase, a sentence on two lines, a long one. */
export function sizeClass(text: string, line = PROMPT_LINE): string {
	if (text.length > TWO_LINES) return "is-wrap is-full"
	if (text.length > line) return "is-wrap"
	return text.length > SHORT ? "is-long" : ""
}

/** Splits off the bracketed notes that say which answer is expected. */
export function splitAsides(text: string): { text: string; aside: boolean }[] {
	return text
		.split(/(\([^)]*\))/)
		.filter((part) => part !== "")
		.map((part) => ({ text: part, aside: part.startsWith("(") }))
}
