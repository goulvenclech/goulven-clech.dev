/** On any ancestor, holds the CSS animations still. */
export const PAUSED = "is-paused"

/** Until `draw` returns false. The browser gives a hidden page no frame. */
export function whileOnScreen(
	element: Element,
	draw: (now: DOMHighResTimeStamp) => boolean,
): void {
	let frame = 0
	const step = (now: DOMHighResTimeStamp) => {
		if (draw(now)) frame = requestAnimationFrame(step)
		else observer.disconnect()
	}
	const observer = new IntersectionObserver((entries) => {
		const { isIntersecting } = entries.at(-1)!
		element.classList.toggle(PAUSED, !isIntersecting)
		cancelAnimationFrame(frame)
		if (isIntersecting) frame = requestAnimationFrame(step)
		else if (!element.isConnected) observer.disconnect()
	})
	observer.observe(element)
}
