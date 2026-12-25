import { describe, it, expect, vi } from "vitest"
import { ResetButton } from "../../src/components/ResetButton"

/** Helper: build a form with controls and a reset-button inside it */
function createForm(
	controls: Array<{
		tag: "input" | "select"
		id: string
		value: string
		options?: string[]
	}>,
	defaults: Record<string, string>,
): { form: HTMLFormElement; resetButton: ResetButton } {
	const form = document.createElement("form")

	for (const ctrl of controls) {
		const el = document.createElement(ctrl.tag)
		el.id = ctrl.id
		if (ctrl.tag === "select" && ctrl.options) {
			for (const optValue of ctrl.options) {
				const option = document.createElement("option")
				option.value = optValue
				option.textContent = optValue
				el.appendChild(option)
			}
		}
		el.value = ctrl.value
		form.appendChild(el)
	}

	const resetButton = document.createElement(
		"reset-button",
	) as unknown as ResetButton
	resetButton.setAttribute("defaults", JSON.stringify(defaults))
	form.appendChild(resetButton)
	document.body.appendChild(form)

	return { form, resetButton }
}

function cleanup(form: HTMLFormElement) {
	form.remove()
}

describe("ResetButton", () => {
	it("is hidden when all controls match their defaults", () => {
		const defaults = { query: "", tag: "" }
		const { form, resetButton } = createForm(
			[
				{ tag: "input", id: "query", value: "" },
				{ tag: "select", id: "tag", value: "", options: ["", "ts", "js"] },
			],
			defaults,
		)

		expect(resetButton.classList.contains("hidden")).toBe(true)

		cleanup(form)
	})

	it("becomes visible when a control differs from its default", () => {
		const defaults = { query: "", tag: "" }
		const { form, resetButton } = createForm(
			[
				{ tag: "input", id: "query", value: "" },
				{ tag: "select", id: "tag", value: "", options: ["", "ts"] },
			],
			defaults,
		)

		const queryInput = form.querySelector<HTMLInputElement>("#query")!
		queryInput.value = "hello"
		form.dispatchEvent(new Event("input"))

		expect(resetButton.classList.contains("hidden")).toBe(false)

		cleanup(form)
	})

	it("resets all controls to their defaults on click", () => {
		const defaults = { query: "", tag: "", year: "" }
		const { form, resetButton } = createForm(
			[
				{ tag: "input", id: "query", value: "search term" },
				{
					tag: "select",
					id: "tag",
					value: "typescript",
					options: ["", "typescript", "js"],
				},
				{
					tag: "select",
					id: "year",
					value: "2025",
					options: ["", "2024", "2025"],
				},
			],
			defaults,
		)

		const button = resetButton.querySelector("button")!
		button.click()

		expect(form.querySelector<HTMLInputElement>("#query")!.value).toBe("")
		expect(form.querySelector<HTMLSelectElement>("#tag")!.value).toBe("")
		expect(form.querySelector<HTMLSelectElement>("#year")!.value).toBe("")

		cleanup(form)
	})

	it("dispatches a reset-filters custom event on click", () => {
		const defaults = { query: "" }
		const { form, resetButton } = createForm(
			[{ tag: "input", id: "query", value: "something" }],
			defaults,
		)

		const handler = vi.fn()
		resetButton.addEventListener("reset-filters", handler)

		const button = resetButton.querySelector("button")!
		button.click()

		expect(handler).toHaveBeenCalledOnce()

		cleanup(form)
	})

	it("works with select elements", () => {
		const defaults = { source: "", sort: "date" }
		const { form, resetButton } = createForm(
			[
				{
					tag: "select",
					id: "source",
					value: "IGDB",
					options: ["", "IGDB", "TMDB"],
				},
				{
					tag: "select",
					id: "sort",
					value: "rating",
					options: ["date", "rating"],
				},
			],
			defaults,
		)

		// Both differ from defaults, so button should be visible
		expect(resetButton.classList.contains("hidden")).toBe(false)

		const button = resetButton.querySelector("button")!
		button.click()

		expect(form.querySelector<HTMLSelectElement>("#source")!.value).toBe("")
		expect(form.querySelector<HTMLSelectElement>("#sort")!.value).toBe("date")
		expect(resetButton.classList.contains("hidden")).toBe(true)

		cleanup(form)
	})

	it.each([
		{
			name: "a select leaves an empty default",
			control: {
				tag: "select",
				id: "source",
				value: "",
				options: ["", "TMDB_MOVIE", "IGDB"],
			},
			changed: "TMDB_MOVIE",
		},
		{
			name: "a select leaves a default that is not empty",
			control: {
				tag: "select",
				id: "sort",
				value: "date",
				options: ["date", "rating"],
			},
			changed: "rating",
		},
		{
			name: "a script fills an input, as when a URL restores the filters",
			control: { tag: "input", id: "query", value: "" },
			changed: "software engineering",
		},
	] as const)(
		"shows on the change event that follows when $name",
		({ control, changed }) => {
			const { form, resetButton } = createForm(
				[{ ...control, options: [...(control.options ?? [])] }],
				{ [control.id]: control.value },
			)
			expect(resetButton.classList.contains("hidden")).toBe(true)
			expect(resetButton.hasActiveFilters()).toBe(false)

			form.querySelector<HTMLInputElement | HTMLSelectElement>(
				`#${control.id}`,
			)!.value = changed
			form.dispatchEvent(new Event("change", { bubbles: true }))

			expect(resetButton.classList.contains("hidden")).toBe(false)
			expect(resetButton.hasActiveFilters()).toBe(true)

			cleanup(form)
		},
	)
})
