import type { FlameState } from "$src/engine"
import { drawing, el } from "../dom"
import { strings } from "../strings"
import markup from "./brazier.svg?raw"

/** On any ancestor, holds the idle animation still. */
export const PAUSED = "is-paused"

/**
 * The drawing is `brazier.svg` and `brazier.css`, and nothing else knows it.
 * A new one reads `data-state`, `is-catching` and `is-paused`.
 */
export function brazier(
	state: FlameState,
	{ catching = false }: { catching?: boolean } = {},
): HTMLElement {
	const svg = drawing(markup)
	svg.setAttribute("data-state", state)
	svg.classList.toggle("is-catching", catching)
	return el(
		"div",
		{ class: "brazier", role: "img", "aria-label": strings.fire[state] },
		svg,
	)
}
