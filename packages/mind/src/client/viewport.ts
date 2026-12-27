/** The sheet at full height, with its margins. */
const ROOM_FOR_SHEET = 468
/** Wider, the sheet keeps its height: `.short` has no rule for it. */
const NARROW = "(max-width: 719px)"
const SHORT = "short"

/**
 * Marks the page while a phone's keyboard covers part of it. Safari shrinks
 * neither the layout nor `dvh` for the keyboard: only the visual viewport knows,
 * and `--visible` holds its height.
 */
export function followKeyboard(viewport = globalThis.visualViewport): void {
	if (!viewport) return
	const update = () => {
		// Zooming in shrinks the visual viewport too, by its scale.
		const visible = viewport.height * viewport.scale
		const short = visible < ROOM_FOR_SHEET && matchMedia(NARROW).matches
		const { classList, style } = document.documentElement
		classList.toggle(SHORT, short)
		style.setProperty("--visible", `${visible}px`)
		// Safari scrolled to the field before the sheet shrank to fit.
		if (short) scrollTo(0, 0)
	}
	viewport.addEventListener("resize", update)
	update()
}
