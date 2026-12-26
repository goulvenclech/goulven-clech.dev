import { drawing } from "./dom"

export const stroke =
	(size: number, path: string, width = 1.8) =>
	() =>
		drawing(
			`<svg viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
		)

const SOUND_BARS = "M4 8.5v3M8 5.5v9M12 3v14M16 7v6"

export const icons = {
	cross: stroke(20, "M5 5l10 10M15 5L5 15"),
	tick: stroke(20, "M4 10.7l3.9 3.9L16 6", 2.1),
	again: stroke(24, "M15.5 6.5A6.5 6.5 0 1 0 16.5 11M15.8 2.8v3.9h-3.9"),
	bars: stroke(24, SOUND_BARS),
	play: () =>
		drawing(
			`<svg viewBox="0 0 20 20" width="24" height="24" aria-hidden="true"><path d="M6.5 4.2v11.6l9.3-5.8z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
		),
	/** Sound, a cursor on its line, a line with a hole in it. */
	listen: stroke(20, SOUND_BARS),
	write: stroke(20, "M10 3v10M7.5 3h5M7.5 13h5M3 17.5h14"),
	cloze: stroke(20, "M1.5 14.5h3M15.5 14.5h3M7 8v6.5h6V8"),
}

/** The proofreader's caret, and the stroke through a wrong letter. */
export const caretMark = () =>
	drawing(`<svg viewBox="0 0 20 11"><path d="M1.5 10L10 1L18.5 10"/></svg>`)
export const strikeMark = () =>
	drawing(
		`<svg viewBox="0 0 40 40" preserveAspectRatio="none"><path vector-effect="non-scaling-stroke" d="M2 27L38 17"/></svg>`,
	)
