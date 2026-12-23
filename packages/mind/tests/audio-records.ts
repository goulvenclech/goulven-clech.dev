import { clipFile } from "../scripts/audio/clip"
import { RECIPE, type ClipRecord } from "../scripts/audio/records"
import { VOICE } from "../scripts/audio/store"

/** A clip that passed the screen, unless told otherwise. */
export const record = (
	text: string,
	over: Partial<ClipRecord> = {},
): ClipRecord => ({
	file: clipFile(VOICE, text),
	text,
	spoken: text,
	sha256: "0".repeat(64),
	attempt: 0,
	ms: 800,
	misread: [],
	mistimed: [],
	margin: 12.5,
	neighbour: "",
	ctc: text,
	whisper: text,
	referee: "",
	agreement: 2,
	passed: true,
	recipe: RECIPE,
	...over,
})
