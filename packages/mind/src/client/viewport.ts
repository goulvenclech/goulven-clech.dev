/** The sheet at full height, with its margins. */
const ROOM_FOR_SHEET = 468
/** Wider, the sheet keeps its height: `.short` has no rule for it. */
const NARROW = "(max-width: 719px)"
const SHORT = "short"

/**
 * Marks the page while a phone's keyboard covers part of it. Safari shrinks
 * neither the layout nor `dvh` for the keyboard: only the visual viewport knows.
 */
export function followKeyboard(viewport = globalThis.visualViewport): void {
	if (!viewport) return
	const update = () => {
		// Zooming in shrinks the visual viewport too, by its scale.
		const short =
			viewport.height * viewport.scale < ROOM_FOR_SHEET &&
			matchMedia(NARROW).matches
		document.documentElement.classList.toggle(SHORT, short)
		// Safari scrolled to the field before the sheet shrank to fit.
		if (short) scrollTo(0, 0)
	}
	viewport.addEventListener("resize", update)
	update()
}
