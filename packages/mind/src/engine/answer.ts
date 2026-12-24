// Relative, with its extension: the deck scripts load this file under Node,
// which knows no alias.
import { clean, FINAL_PUNCTUATION, foldLetter } from "../spelling.ts"

/**
 * `text` is always the canonical spelling, except on `extra`, which only the
 * learner wrote.
 */
export type DiffPart =
	| { kind: "same"; text: string }
	| { kind: "wrong"; text: string; typed: string }
	| { kind: "missing"; text: string }
	| { kind: "extra"; text: string }

export interface Comparison {
	correct: boolean
	/** Reading order, neighbouring parts of one kind merged. */
	diff: readonly DiffPart[]
}

const sameLetter = (a: string, b: string): boolean =>
	foldLetter(a) === foldLetter(b)

/**
 * Every letter, its length and its diacritics count: tuli, tuuli and tulli are
 * three words. Letter case, spacing and final `. ! ?` do not.
 */
export function compareAnswer(typed: string, expected: string): Comparison {
	const canonical = clean(expected)
	const core = canonical.replace(FINAL_PUNCTUATION, "")
	const diff = align(
		Array.from(clean(typed).replace(FINAL_PUNCTUATION, "")),
		Array.from(core),
	)
	const correct = diff.every(({ kind }) => kind === "same")
	const ending = canonical.slice(core.length)
	if (ending) append(diff, { kind: "same", text: ending })
	return { correct, diff }
}

const MISSING = 0
const EXTRA = 1
const SAME = 2
const WRONG = 3
/**
 * Tried in this order when two alignments are as good. Read backwards, a gap
 * first marks the second letter of a pair as the missing one (tu[u]li).
 */
const KINDS = [MISSING, EXTRA, SAME, WRONG]
/** One edit weighs more than any number of parts. */
const EDIT = 2 ** 12

/**
 * Fewest edits between the two spellings, by letter. Among those, the fewest
 * parts: a word typed alone stays whole against its sentence.
 */
function align(typed: string[], expected: string[]): DiffPart[] {
	const width = expected.length + 1
	// For the first i typed and j expected letters, by the kind of the last part.
	const cost = new Float64Array((typed.length + 1) * width * KINDS.length)
	const at = (i: number, j: number, kind: number): number =>
		(i * width + j) * KINDS.length + kind
	/** The cheapest alignment a part of `kind` can follow, and its last part. */
	const before = (i: number, j: number, kind: number) => {
		let best = { cost: Infinity, kind }
		for (const previous of KINDS) {
			const value = cost[at(i, j, previous)] + (previous === kind ? 0 : 1)
			if (value < best.cost) best = { cost: value, kind: previous }
		}
		return best
	}
	const matched = (i: number, j: number): number =>
		sameLetter(typed[i - 1], expected[j - 1]) ? SAME : WRONG

	for (let i = 0; i <= typed.length; i++)
		for (let j = i === 0 ? 1 : 0; j <= expected.length; j++) {
			cost.fill(Infinity, at(i, j, 0), at(i, j, KINDS.length))
			if (j > 0) cost[at(i, j, MISSING)] = before(i, j - 1, MISSING).cost + EDIT
			if (i > 0) cost[at(i, j, EXTRA)] = before(i - 1, j, EXTRA).cost + EDIT
			if (i > 0 && j > 0) {
				const kind = matched(i, j)
				cost[at(i, j, kind)] =
					before(i - 1, j - 1, kind).cost + (kind === WRONG ? EDIT : 0)
			}
		}

	const reversed: DiffPart[] = []
	let i = typed.length
	let j = expected.length
	let kind = MISSING
	for (const last of KINDS)
		if (cost[at(i, j, last)] < cost[at(i, j, kind)]) kind = last
	while (i > 0 || j > 0) {
		if (kind === MISSING)
			reversed.push({ kind: "missing", text: expected[--j] })
		else if (kind === EXTRA) reversed.push({ kind: "extra", text: typed[--i] })
		else {
			i--
			j--
			reversed.push(
				kind === SAME
					? { kind: "same", text: expected[j] }
					: { kind: "wrong", text: expected[j], typed: typed[i] },
			)
		}
		kind = before(i, j, kind).kind
	}

	const parts: DiffPart[] = []
	for (const part of reversed.reverse()) append(parts, part)
	return parts
}

function append(parts: DiffPart[], part: DiffPart): void {
	const last = parts.at(-1)
	if (last?.kind !== part.kind) {
		parts.push({ ...part })
		return
	}
	last.text += part.text
	if (last.kind === "wrong" && part.kind === "wrong") last.typed += part.typed
}
