import type { Face } from "./card"
import { el } from "./dom"

export interface Picture {
	src: string
	/** Width over height, known before it loads, so that nothing moves. */
	ratio: number
	/** What it shows, without giving its name away. */
	alt: string
	/** Written under it, once two are to be told apart. */
	name?: string
	/** Written under it: how to word the answer. */
	cue?: string
}

/** The pictures a card asks about. */
export const picturesOf = (...pictures: readonly Picture[]): HTMLElement =>
	el(
		"div",
		{ class: "pictures" },
		...pictures.map(({ src, ratio, alt, name, cue }) => {
			const caption = name || cue
			return el(
				"figure",
				{ style: `--ratio: ${ratio}` },
				el("img", { src, alt: name ? "" : alt, draggable: "false" }),
				caption ? el("figcaption", {}, caption) : null,
			)
		}),
	)

/** A map or a picture stretches its sheet, which `picture.css` knows by this. */
export function pictured(face: Face): Face {
	face.given.classList.add("pictured")
	return face
}
