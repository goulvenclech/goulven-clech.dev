import type { FlameState } from "$src/engine"
import { drawing, el } from "../dom"
import { strings } from "../strings"
import markup from "./brazier.svg?raw"

/** On any ancestor, holds the idle animation still. */
export const PAUSED = "is-paused"

/**
 * The drawing is `brazier.svg` and `brazier.css`, and nothing else knows it.
 * A new one reads `data-state`, `is-catching` and `is-paused`, and marks what
 * belongs to one state only with `data-on`.
 */
export function brazier(
	state: FlameState,
	{ catching = false }: { catching?: boolean } = {},
): HTMLElement {
	const svg = drawing(markup)
	svg.setAttribute("data-state", state)
	// Hidden by CSS, the other states would still run their animations.
	for (const part of svg.querySelectorAll("[data-on]"))
		if (part.getAttribute("data-on") !== state) part.remove()
	svg.classList.toggle("is-catching", catching)
	return el(
		"div",
		{ class: "brazier", role: "img", "aria-label": strings.fire[state] },
		svg,
	)
}
