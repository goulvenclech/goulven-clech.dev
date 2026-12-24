/**
 * How a spelling is read wherever one is compared: every letter, its length
 * and its diacritics count, while letter case, spacing, final `. ! ?` and the
 * kind of apostrophe do not.
 */
export const FINAL_PUNCTUATION = /[\s.!?]+$/

export const clean = (text: string): string =>
	text.normalize("NFC").replace(/\s+/g, " ").trim()

/** Phone keyboards type a curly apostrophe on their own (vaa’an). */
export const foldLetter = (letter: string): string =>
	letter === "’" ? "'" : letter.toLowerCase()

/** Two spellings that count as the same have the same fold. */
export const fold = (text: string): string =>
	Array.from(clean(text).replace(FINAL_PUNCTUATION, ""), foldLetter).join("")
