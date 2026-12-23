import type { Comparison, DiffPart } from "$src/engine"

/** Letters written above the line. Longer ones are read in the answer below. */
const MAX_ABOVE = 3
const MAX_MARKS = 8
const FAR_SHARE = 0.45

export type Mark =
	| { kind: "same"; text: string }
	/** Letters to insert, `above` when there is room for them. */
	| { kind: "insert"; above: string }
	| { kind: "strike"; text: string; above: string }

export interface Correction {
	/** What was typed, marked up. A single strike when it is too far off. */
	wrote: Mark[]
	/** The answer, with the letters that were wrong or missing. */
	answer: { text: string; corrected: boolean }[]
}

const above = (text: string) => (text.length > MAX_ABOVE ? "" : text)

function markOf(part: DiffPart): Mark {
	switch (part.kind) {
		case "same":
			return { kind: "same", text: part.text }
		case "missing":
			return { kind: "insert", above: above(part.text) }
		case "wrong":
			return { kind: "strike", text: part.typed, above: above(part.text) }
		case "extra":
			return { kind: "strike", text: part.text, above: "" }
	}
}

/**
 * Past about half of wrong letters the marks would crowd and teach nothing.
 * Missing letters never count: an unfinished answer is right so far.
 */
function isFar(typed: string, diff: readonly DiffPart[]): boolean {
	const wrong = diff
		.map((part) =>
			part.kind === "wrong"
				? part.typed.length
				: part.kind === "extra"
					? part.text.length
					: 0,
		)
		.reduce((sum, length) => sum + length, 0)
	const marks = diff.filter(({ kind }) => kind !== "same").length
	return wrong > typed.length * FAR_SHARE || marks > MAX_MARKS
}

export function correctionOf(typed: string, { diff }: Comparison): Correction {
	const far = isFar(typed, diff)
	return {
		wrote: far
			? [{ kind: "strike", text: typed, above: "" }]
			: diff.map(markOf),
		answer: diff
			.filter(({ kind }) => kind !== "extra")
			.map(({ kind, text }) => ({ text, corrected: !far && kind !== "same" })),
	}
}
