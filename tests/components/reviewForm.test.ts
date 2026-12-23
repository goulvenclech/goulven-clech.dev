// @vitest-environment node
// Astro only renders the page here; happy-dom then plays the browser.
import { Window } from "happy-dom"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { experimental_AstroContainer as AstroContainer } from "astro/container"
import { todayIsoDay } from "$src/catalogue/date"
import { initReviewForm } from "$components/catalogue/reviewForm"
import NewReviewPage from "../../src/pages/catalogue/new.astro"

const TYPED = {
	date: "2025-01-15",
	source: "IGDB",
	"source-id": "26226",
	review: "A masterpiece",
}

const EMOTIONS = [
	{ id: 7, emoji: "🌿", name: "nostalgic" },
	{ id: 2, emoji: "🤗", name: "comforted" },
	{ id: 3, emoji: "😌", name: "satisfied" },
	{ id: 4, emoji: "😱", name: "scared" },
]

const json = (data: unknown, status = 200) =>
	new Response(JSON.stringify(data), { status })

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const page = await (
	await AstroContainer.create({
		astroConfig: { site: "https://goulven-clech.dev" },
	})
).renderToString(NewReviewPage)

describe("the review form", () => {
	let form: HTMLFormElement
	let dialog: HTMLDialogElement
	let saves: { body: unknown; answer: (response: Response | Error) => void }[]
	let signIns: { body: unknown; answer: (response: Response | Error) => void }[]
	let emotions: () => Response
	let usedDates: () => Response | Promise<Response>

	const control = (id: string) =>
		form.querySelector<HTMLInputElement>(`#${id}`)!
	const button = () =>
		form.querySelector<HTMLButtonElement>("button[type=submit]")!
	// Read through the role, which is what announces them to a screen reader.
	const said = (id: string) =>
		form.querySelector(`#${id}[role=status]`)!.textContent
	const message = () => said("form-message")
	const typed = () =>
		Object.fromEntries(Object.keys(TYPED).map((id) => [id, control(id).value]))

	function feel(...names: string[]) {
		for (const label of form.querySelectorAll("fieldset label"))
			label.querySelector("input")!.checked = names.some((name) =>
				label.textContent.includes(name),
			)
	}

	async function pickDateMode(mode: string) {
		control("date-mode").value = mode
		control("date-mode").dispatchEvent(new Event("change"))
		await flush()
	}

	beforeEach(async () => {
		saves = []
		signIns = []
		emotions = () => json(EMOTIONS)
		usedDates = () => json([])
		vi.spyOn(console, "error").mockImplementation(() => {})
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string, init?: RequestInit) => {
				if (url === "/api/catalogue/emotions") return emotions()
				if (url === "/api/catalogue/dates") return usedDates()
				return new Promise<Response>((resolve, reject) =>
					(url === "/api/catalogue/sign-in" ? signIns : saves).push({
						body: JSON.parse(init!.body as string),
						answer: (response) =>
							response instanceof Error ? reject(response) : resolve(response),
					}),
				)
			}),
		)

		const browser = new Window()
		browser.document.body.innerHTML = page
		vi.stubGlobal("document", browser.document)
		vi.stubGlobal("FormData", browser.FormData)
		vi.stubGlobal("Event", browser.Event)
		form = document.querySelector("form")!
		dialog = document.querySelector("dialog")!
	})

	afterEach(() => {
		vi.unstubAllGlobals()
		vi.restoreAllMocks()
	})

	async function start() {
		initReviewForm(form, dialog)
		await flush()
		for (const [id, value] of Object.entries(TYPED)) control(id).value = value
		feel("nostalgic", "scared")
	}

	it("never lets the browser submit, before its script runs or after", async () => {
		expect(button().disabled).toBe(true)

		await start()
		expect(button().disabled).toBe(false)
		const submit = new Event("submit", { cancelable: true })
		form.dispatchEvent(submit)
		expect(submit.defaultPrevented).toBe(true)
	})

	const password = () => dialog.querySelector<HTMLInputElement>("#password")!
	const signInButton = () =>
		dialog.querySelector<HTMLButtonElement>("[type=submit]")!

	async function submitToSignIn() {
		await start()
		button().click()
		saves[0]!.answer(json({ error: "Unauthorized" }, 401))
		await flush()
	}

	it("asks for the password when signed out, then saves the review as typed", async () => {
		await submitToSignIn()
		expect(dialog.open).toBe(true)

		password().value = "secret"
		signInButton().click()
		expect(signIns.map(({ body }) => body)).toEqual([{ password: "secret" }])
		signIns[0]!.answer(json({ ok: true }))
		await flush()

		expect(dialog.open).toBe(false)
		expect(message()).toBe("Saving…")
		expect(password().value).toBe("")
		expect(saves).toHaveLength(2)
		expect(saves[1]!.body).toEqual(saves[0]!.body)
		expect(JSON.stringify(saves)).not.toContain("secret")

		saves[1]!.answer(json({ ok: true }, 201))
		await flush()
		expect(message()).toBe("Review saved.")
	})

	it.each([
		[json({ error: "Unauthorized" }, 401), "Wrong password"],
		[json({ error: "Too many" }, 429), "wait a minute"],
		[new TypeError("Failed to fetch"), "Couldn't check the password"],
	])("lets the password be tried again (%#)", async (answer, reason) => {
		await submitToSignIn()
		password().value = "wrong"
		signInButton().click()
		signIns[0]!.answer(answer)
		await flush()

		expect(dialog.open).toBe(true)
		expect(dialog.querySelector("[role=alert]")!.textContent).toContain(reason)
		expect(saves).toHaveLength(1)

		signInButton().click()
		expect(signIns).toHaveLength(2)
	})

	it("keeps the review when the sign-in is cancelled, and asks again", async () => {
		await submitToSignIn()
		password().value = "half-typed"
		dialog.querySelector<HTMLButtonElement>("[type=button]")!.click()
		await flush()

		expect(dialog.open).toBe(false)
		expect(password().value).toBe("")
		expect(message()).toContain("not saved")
		expect(typed()).toEqual(TYPED)
		expect(form.querySelectorAll("fieldset :checked")).toHaveLength(2)

		button().click()
		saves[1]!.answer(json({ error: "Unauthorized" }, 401))
		await flush()
		expect(dialog.open).toBe(true)
	})

	it("forgets a refusal that came after the dialog was cancelled", async () => {
		await submitToSignIn()
		password().value = "wrong"
		signInButton().click()
		dialog.querySelector<HTMLButtonElement>("[type=button]")!.click()
		signIns[0]!.answer(json({ error: "Unauthorized" }, 401))
		await flush()

		button().click()
		saves[1]!.answer(json({ error: "Unauthorized" }, 401))
		await flush()
		expect(dialog.open).toBe(true)
		expect(dialog.querySelector("[role=alert]")!.textContent).toBe("")
	})

	it("doesn't ask forever when the browser drops the sign-in", async () => {
		await submitToSignIn()
		signInButton().form!.dispatchEvent(new Event("submit"))
		signIns[0]!.answer(json({ ok: true }))
		await flush()
		saves[1]!.answer(json({ error: "Unauthorized" }, 401))
		await flush()

		expect(dialog.open).toBe(false)
		expect(message()).toContain("isn't signed in")
		expect(typed()).toEqual(TYPED)
	})

	it("says when the emotions didn't load", async () => {
		emotions = () => json({ error: "down" }, 500)
		await start()

		expect(said("emotions-message")).toContain("didn't load")
	})

	it("saves one review on a double click, then empties the form", async () => {
		await start()

		button().click()
		button().click()
		expect(message()).toBe("Saving…")
		expect(button().disabled).toBe(false) // or the keyboard loses its place
		expect(saves.map(({ body }) => body)).toEqual([
			{
				date: "2025-01-15",
				source: "IGDB",
				source_id: "26226",
				rating: 5,
				emotions: [7, 4],
				comment: "A masterpiece",
			},
		])

		saves[0]!.answer(json({ ok: true }, 201))
		await flush()
		expect(message()).toBe("Review saved.")
		expect(control("review").value).toBe("")
	})

	it.each([
		[404, "source ID"],
		[429, "wait a minute"],
		[500, "didn't confirm"],
	])("keeps everything typed on a %i and says why", async (status, reason) => {
		await start()

		button().click()
		saves[0]!.answer(json({ error: "refused" }, status))
		await flush()

		expect(message()).toContain(reason)
		expect(typed()).toEqual(TYPED)
		expect(form.querySelectorAll("fieldset :checked")).toHaveLength(2)

		button().click()
		expect(saves).toHaveLength(2)
	})

	it("doesn't call a review unsaved when the answer got lost", async () => {
		await start()

		button().click()
		saves[0]!.answer(new TypeError("Failed to fetch"))
		await flush()

		expect(message()).toContain("Check the catalogue")
		expect(typed()).toEqual(TYPED)
	})

	it.each([[[]], [["nostalgic", "comforted", "satisfied", "scared"]]])(
		"asks for 1 to 3 emotions when given %j",
		async (names) => {
			await start()
			feel(...names)

			button().click()

			expect(message()).toBe("Choose 1 to 3 emotions.")
			expect(saves).toHaveLength(0)
		},
	)

	it("hands the date back when no free day can be picked", async () => {
		await start()
		usedDates = () => json({ error: "down" }, 500)

		await pickDateMode("adolescence")

		expect(said("date-message")).toContain("Choose one yourself")
		expect(control("date-mode").value).toBe("custom")
		expect(control("date").readOnly).toBe(false)

		button().click()
		saves[0]!.answer(json({ ok: true }, 201))
		await flush()
		expect(said("date-message")).toBe("")
	})

	it("locks a free day of the chosen era until the review is saved", async () => {
		await start()

		await pickDateMode("adolescence")
		expect(control("date").value).toMatch(/^20(08|09|1[0-4])-/)
		expect(control("date").readOnly).toBe(true)

		button().click()
		saves[0]!.answer(json({ ok: true }, 201))
		await flush()
		expect(control("date-mode").value).toBe("custom")
		expect(control("date").readOnly).toBe(false)
	})

	it("keeps the last date mode chosen when an era answers late", async () => {
		await start()
		let answerEra!: (response: Response) => void
		usedDates = () => new Promise((resolve) => (answerEra = resolve))

		await pickDateMode("adolescence")
		await pickDateMode("today")
		answerEra(json([]))
		await flush()

		expect(control("date").value).toBe(todayIsoDay())
	})
})
