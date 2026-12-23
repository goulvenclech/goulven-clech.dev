import type { AuthResult } from "$src/store"
import { el } from "./dom"
import { button, closeButton, withAsides } from "./sheet"
import { strings } from "./strings"

const text = strings.password
const TITLE_ID = "password-title"
const FIELD_ID = "password"
const NOTE_ID = "password-note"

export interface PasswordDialogOptions {
	/** This device has answers already: the password was known once. */
	again: boolean
	/** Called inside the tap, before any wait. */
	onSubmit?: () => void
	authenticate: (password: string) => Promise<AuthResult>
	sync: () => Promise<unknown>
	onDone: () => void
	onCancel: () => void
}

/** The lesson's sheet, where the first card will be. */
export function passwordDialog({
	again,
	onSubmit,
	authenticate,
	sync,
	onDone,
	onCancel,
}: PasswordDialogOptions): HTMLDialogElement {
	const field = el("input", {
		id: FIELD_ID,
		class: "field",
		type: "password",
		autocomplete: "current-password",
		enterkeyhint: "go",
		// `showModal` would otherwise focus the close button.
		autofocus: true,
		"aria-describedby": NOTE_ID,
	})
	// Never replaced, so that screen readers announce what changes in it.
	const note = el(
		"p",
		{ class: "note", id: NOTE_ID, "aria-live": "assertive" },
		text.why,
	)
	const submit = button("main", {
		label: text.submit,
		hint: "Enter",
		submit: true,
	})
	const label = submit.querySelector("span")!

	const close = () => {
		dialog.close()
		// Never leave the password sitting in the page.
		field.value = ""
		dialog.remove()
	}
	const cancel = () => {
		close()
		onCancel()
	}
	const wait = (doing: string) => {
		submit.disabled = true
		field.readOnly = true
		label.textContent = doing
	}
	const refuse = (reason: string) => {
		submit.disabled = false
		field.readOnly = false
		label.textContent = text.submit
		note.textContent = reason
		note.classList.add("is-error")
		field.setAttribute("aria-invalid", "true")
		field.focus()
		field.select()
	}

	const form = el(
		"form",
		{ class: "sheet", novalidate: true },
		el("div", { class: "bar" }, closeButton(text.cancel, cancel)),
		el("h2", { class: "kind", id: TITLE_ID }, text.title),
		el(
			"label",
			{ class: "given is-wrap", for: FIELD_ID },
			...withAsides(again ? text.askAgain : text.ask),
		),
		el("div", { class: "reply is-field" }, field),
		el("div", { class: "more" }, note),
		el("div", { class: "acts" }, submit),
	)
	const dialog = el("dialog", { "aria-labelledby": TITLE_ID }, form)
	dialog.addEventListener("cancel", (event) => {
		event.preventDefault()
		cancel()
	})

	form.addEventListener("submit", async (event) => {
		event.preventDefault()
		if (submit.disabled) return
		if (!field.value) return refuse(text.empty)
		onSubmit?.()
		wait(text.checking)
		// It only rejects on a site built without its API address.
		const result = await authenticate(field.value).catch(
			() => "offline" as const,
		)
		if (!dialog.isConnected) return
		if (result !== "ok") return refuse(text.refused[result])
		wait(text.syncing)
		await sync()
		if (!dialog.isConnected) return
		close()
		onDone()
	})
	return dialog
}
