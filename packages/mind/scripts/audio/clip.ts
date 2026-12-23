import { createHash } from "node:crypto"

/**
 * A clip is named by what it says, so a rerun only renders new texts. The
 * text is hashed exactly as the deck writes it: how it is spoken (lead-in,
 * pace, a respelling) never enters the name.
 */
export const clipFile = (voice: string, text: string): string =>
	`${createHash("sha256").update(`${voice}\n${text}`).digest("hex").slice(0, 16)}.m4a`
