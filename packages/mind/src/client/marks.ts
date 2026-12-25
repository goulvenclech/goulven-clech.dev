import type { Comparison, DiffPart } from "$src/engine"
import { compareAnswer } from "$src/engine/answer"
import { clean, FINAL_PUNCTUATION } from "$src/spelling"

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

type Side = "typed" | "expected"

const lengthIn = (part: DiffPart, side: Side): number =>
	part.kind === (side === "typed" ? "missing" : "extra") ? 0 : part.text.length

function cut(part: DiffPart, at: number): DiffPart[] {
	const halves = [part.text.slice(0, at), part.text.slice(at)]
	return halves.map((text, half) =>
		part.kind === "wrong"
			? {
					...part,
					text,
					typed: half ? part.typed.slice(at) : part.typed.slice(0, at),
				}
			: { ...part, text },
	)
}

/**
 * The comparison as if a word one side may leave out were not there, with the
 * word put back whole where it stood. Left in, its letters are matched to the
 * ones around it: `m[inä m]aksaa`.
 */
export function compareSparing(
	typed: string,
	expected: string,
	isOptional: (text: string) => boolean,
): Comparison {
	const answer = clean(expected)
	const ending = FINAL_PUNCTUATION.exec(answer)?.[0] ?? ""
	const words = {
		typed: clean(typed).replace(FINAL_PUNCTUATION, "").split(" "),
		expected: answer.slice(0, answer.length - ending.length).split(" "),
	}
	const lifted = (["typed", "expected"] as const).flatMap((side) => {
		const at = words[side].findIndex(isOptional)
		if (at < 0) return []
		const [word] = words[side].splice(at, 1)
		const before = words[side].slice(0, at).join(" ")
		const isLast = at === words[side].length
		return [
			{
				side,
				text: isLast ? ` ${word}` : `${word} `,
				offset: before.length + (at && !isLast ? 1 : 0),
			},
		]
	})
	const comparison = compareAnswer(
		words.typed.join(" "),
		words.expected.join(" ") + ending,
	)
	const diff = [...comparison.diff]
	for (const { side, text, offset } of lifted) {
		const whole: DiffPart = {
			kind: side === "typed" ? "extra" : "missing",
			text,
		}
		let end = 0
		const at = diff.findIndex((part) => (end += lengthIn(part, side)) > offset)
		if (at < 0) {
			diff.push(whole)
			continue
		}
		const inside = offset - (end - lengthIn(diff[at], side))
		const [before, after] = cut(diff[at], inside)
		diff.splice(at, 1, ...(inside ? [before, whole, after] : [whole, after]))
	}
	return { ...comparison, diff }
}

export function correctionOf(
	typed: string,
	{ diff }: Comparison,
	isOptional: (text: string) => boolean = () => false,
): Correction {
	const isSpared = (part: DiffPart) =>
		(part.kind === "extra" || part.kind === "missing") && isOptional(part.text)
	const far = isFar(
		typed,
		diff.filter((part) => !isSpared(part)),
	)
	const [first, second] = diff
	const opensAnew = first && isSpared(first) && second?.kind === "same"
	const cased = (text: string) =>
		(first.kind === "extra" ? text[0].toLowerCase() : text[0].toUpperCase()) +
		text.slice(1)
	return {
		wrote: far
			? [{ kind: "strike", text: typed, above: "" }]
			: diff
					.filter((part) => !(part.kind === "missing" && isSpared(part)))
					.map((part) => {
						if (isSpared(part)) return { kind: "same", text: part.text }
						return part === second && opensAnew
							? { kind: "same", text: cased(part.text) }
							: markOf(part)
					}),
		answer: diff
			.filter(({ kind }) => kind !== "extra")
			.map((part) => ({
				text: part.text,
				corrected: !far && part.kind !== "same" && !isSpared(part),
			})),
	}
}
