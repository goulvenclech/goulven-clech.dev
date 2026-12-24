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

const isLetter = (letter: string | undefined): boolean =>
	letter !== undefined && /[\p{L}\p{N}]/u.test(letter)

const isTyped = (part: DiffPart): boolean =>
	part.kind === "same" ? isLetter(part.text) : part.kind !== "missing"

/**
 * The letters a missing part takes from the words it cuts. The whole words it
 * also covers were not caught, which is no slip of spelling.
 */
function lettersCut(answer: string, at: number, text: string): number {
	const words = text.split(/[^\p{L}\p{N}]+/u)
	const isCutBefore = isLetter(answer[at - 1])
	const isCutAfter = isLetter(answer[at + text.length])
	return words
		.filter(
			(_, index) =>
				(index === 0 && isCutBefore) ||
				(index === words.length - 1 && isCutAfter),
		)
		.join("").length
}

const plain = (letter: string): string =>
	letter.normalize("NFD")[0].toLowerCase()

const sorted = (text: string): string => Array.from(text, plain).sort().join("")

/**
 * A letter that only lacks its dots is nearly right, and letters in the wrong
 * order are one slip.
 */
function lettersOff(typed: string, expected: string): number {
	const right = Array.from(expected)
	const off = Array.from(typed).filter(
		(letter, index) => plain(letter) !== plain(right[index]),
	).length
	return sorted(typed) === sorted(expected) ? Math.min(off, 1) : off
}

/**
 * Past about half of wrong letters the marks would crowd and teach nothing.
 * Letters left out of a word count too, as many as a caret can show. Whole
 * words that were not caught do not, nor what follows the last letter typed:
 * an unfinished answer is right so far.
 */
function isFar(typed: string, diff: readonly DiffPart[]): boolean {
	const typedUntil = diff.findLastIndex(isTyped)
	const answer = diff
		.map((part) => (part.kind === "extra" ? "" : part.text))
		.join("")
	let wrong = 0
	let leftOut = 0
	let at = 0
	diff.forEach((part, index) => {
		if (part.kind === "extra") {
			wrong += part.text.length
			return
		}
		if (part.kind === "wrong") wrong += lettersOff(part.typed, part.text)
		else if (part.kind === "missing" && index < typedUntil)
			leftOut += Math.min(lettersCut(answer, at, part.text), MAX_ABOVE)
		at += part.text.length
	})
	const marks = diff.filter(({ kind }) => kind !== "same").length
	return (
		wrong + leftOut > (typed.length + leftOut) * FAR_SHARE || marks > MAX_MARKS
	)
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
