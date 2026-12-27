// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest"
import { followKeyboard } from "$src/client/viewport"

const width = (value: number) =>
	vi.stubGlobal(
		"matchMedia",
		(query: string) =>
			({
				matches: value <= Number(/max-width: (\d+)px/.exec(query)?.[1]),
			}) as MediaQueryList,
	)
afterEach(() => vi.unstubAllGlobals())

it("leaves a wide screen to the browser, where the sheet keeps its height", () => {
	width(1180)
	const scroll = vi.fn()
	vi.stubGlobal("scrollTo", scroll)
	const viewport = Object.assign(new EventTarget(), { height: 400, scale: 1 })
	followKeyboard(viewport as unknown as VisualViewport)
	expect(document.documentElement.classList.contains("short")).toBe(false)
	expect(scroll).not.toHaveBeenCalled()
})

it("marks the page only while the keyboard takes the sheet's room", () => {
	width(375)
	const viewport = Object.assign(new EventTarget(), { height: 745, scale: 1 })
	followKeyboard(viewport as unknown as VisualViewport)
	const isShort = () => document.documentElement.classList.contains("short")
	expect(isShort()).toBe(false)
	for (const [height, scale, short] of [
		[417, 1, true],
		[745, 1, false],
		// Zoomed in twice, without a keyboard.
		[372.5, 2, false],
	] as const) {
		Object.assign(viewport, { height, scale })
		viewport.dispatchEvent(new Event("resize"))
		expect(isShort()).toBe(short)
		expect(document.documentElement.style.getPropertyValue("--visible")).toBe(
			`${height * scale}px`,
		)
	}
})
