import { describe, expect, it } from "vitest"
import { keyAction, type KeyPress } from "$src/client/keyboard"

const press = (key: string, more: Partial<KeyPress> = {}) =>
	keyAction({
		key,
		repeat: false,
		modified: false,
		focus: "none",
		tabbed: false,
		...more,
	})

describe("keyAction", () => {
	it("presses the button that shows the key, in either case", () => {
		expect(press("1")).toEqual({ kind: "press", key: "1" })
		expect(press("R", { focus: "main" })).toEqual({ kind: "press", key: "r" })
	})

	it("leaves every letter to the field, but not Escape", () => {
		for (const key of ["r", "1", " ", "Enter"])
			expect(press(key, { focus: "field" })).toEqual({ kind: "native" })
		expect(press("Escape", { focus: "field" })).toEqual({ kind: "leave" })
	})

	it("lets Enter press a focused button once, however long it is held", () => {
		expect(press("Enter", { focus: "main" })).toEqual({ kind: "native" })
		expect(press("Enter", { focus: "main", repeat: true })).toEqual({
			kind: "swallow",
		})
	})

	it("keeps Enter for the main button until Tab chooses another", () => {
		const main = { kind: "press", key: "enter" }
		expect(press("Enter")).toEqual(main)
		expect(press("Enter", { focus: "control" })).toEqual(main)
		expect(press("Enter", { focus: "control", tabbed: true })).toEqual({
			kind: "native",
		})
	})

	it("replays with Space, unless Tab chose the button", () => {
		const replay = { kind: "press", key: " " }
		expect(press(" ", { focus: "main" })).toEqual(replay)
		expect(press(" ")).toEqual(replay)
		expect(press(" ", { focus: "main", tabbed: true })).toEqual({
			kind: "native",
		})
		expect(press(" ", { focus: "control" })).toEqual({ kind: "native" })
	})

	it("never lets a held Enter answer the card it lands on", () => {
		for (const focus of ["field", "none", "control"] as const)
			expect(press("Enter", { focus, repeat: true })).toEqual({
				kind: "swallow",
			})
	})

	it("never takes a browser shortcut or a held letter", () => {
		expect(press("r", { modified: true })).toEqual({ kind: "native" })
		expect(press("2", { repeat: true })).toEqual({ kind: "native" })
		expect(press(" ", { focus: "field", repeat: true })).toEqual({
			kind: "native",
		})
	})
})
