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

const FINAL_PUNCTUATION = /[\s.!?]+$/

const clean = (text: string): string =>
	text.normalize("NFC").replace(/\s+/g, " ").trim()

/** Phone keyboards type a curly apostrophe on their own (vaa’an). */
const fold = (letter: string): string =>
	letter === "’" ? "'" : letter.toLowerCase()

const sameLetter = (a: string, b: string): boolean => fold(a) === fold(b)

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

/** Fewest edits between the two spellings, by letter. */
function align(typed: string[], expected: string[]): DiffPart[] {
	// distance[i][j]: edits between the first i typed and j expected letters.
	const distance = Array.from({ length: typed.length + 1 }, (_, i) =>
		Array.from({ length: expected.length + 1 }, (_, j) => (i === 0 ? j : i)),
	)
	for (let i = 1; i <= typed.length; i++)
		for (let j = 1; j <= expected.length; j++)
			distance[i][j] = Math.min(
				distance[i - 1][j - 1] +
					(sameLetter(typed[i - 1], expected[j - 1]) ? 0 : 1),
				distance[i - 1][j] + 1,
				distance[i][j - 1] + 1,
			)

	const reversed: DiffPart[] = []
	let i = typed.length
	let j = expected.length
	while (i > 0 || j > 0) {
		const here = distance[i][j]
		// Gaps go first: read backwards, that marks the second letter of a pair
		// as the missing one (tu[u]li).
		if (j > 0 && here === distance[i][j - 1] + 1)
			reversed.push({ kind: "missing", text: expected[--j] })
		else if (i > 0 && here === distance[i - 1][j] + 1)
			reversed.push({ kind: "extra", text: typed[--i] })
		else {
			i--
			j--
			reversed.push(
				sameLetter(typed[i], expected[j])
					? { kind: "same", text: expected[j] }
					: { kind: "wrong", text: expected[j], typed: typed[i] },
			)
		}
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
