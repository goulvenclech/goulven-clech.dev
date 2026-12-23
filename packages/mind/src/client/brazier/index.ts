import type { FlameState } from "$src/engine"
import { drawing, el } from "../dom"
import { strings } from "../strings"
import markup from "./brazier.svg?raw"
import { flame, type Change } from "./flame"
import { smoke } from "./smoke"
import { whileOnScreen } from "./whileOnScreen"

export { HOLD } from "./flame"
export { PAUSED } from "./whileOnScreen"

/** A moment that stands well on its own. */
const STILL = 9.2
/** Seconds after which a fire that goes out has nothing left to draw. */
const GONE = 3

export function brazier(
	state: FlameState,
	{
		from,
		opened = performance.now(),
	}: {
		from?: FlameState
		/** One clock for both, or the earlier fire would jump as it is replaced. */
		opened?: DOMHighResTimeStamp
	} = {},
): HTMLElement {
	const svg = drawing(markup)
	svg.setAttribute("data-state", state)
	if (from) svg.setAttribute("data-from", from)
	const element = el(
		"div",
		{ class: "brazier", role: "img", "aria-label": strings.fire[state] },
		svg,
	)

	const fire = svg.querySelector(".bz-fire")!
	const core = svg.querySelector(".bz-core")!
	const thread = svg.querySelector(".bz-smoke")!
	const draw = (seconds: number, change?: Change) => {
		const shape = flame(seconds, state, change)
		fire.setAttribute("d", shape.body)
		core.setAttribute("d", shape.core)
		thread.setAttribute("d", smoke(seconds, state, change))
	}
	const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches
	if (isStill || (state === "out" && !from)) {
		draw(STILL)
		return element
	}

	const drawSince = (at: number, seconds: number) =>
		draw(seconds, from && { from, at })
	const secondsAt = (now: DOMHighResTimeStamp) => (now - opened) / 1000
	const created = secondsAt(performance.now())
	drawSince(created, created)
	// Not `created`: a page hidden until morning has yet to show the change.
	let seen: number | undefined
	whileOnScreen(element, (now) => {
		const seconds = secondsAt(now)
		seen ??= seconds
		drawSince(seen, seconds)
		return state !== "out" || seconds - seen < GONE
	})
	return element
}
