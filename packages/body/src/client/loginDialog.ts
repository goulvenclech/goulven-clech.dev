import { el, MUTED, type Modal } from "./dom"
import { requestSyncToken, sync } from "./sync"

// Today can hold two: the notice of a refused sign-in, and the one that logging
// asks for.
let dialogCount = 0

export function loginDialog(
	onFinished: (authenticated: boolean) => void,
): Modal {
	const count = ++dialogCount
	const titleId = `login-dialog-title-${count}`
	const passwordId = `sync-password-${count}`
	const password = el("input", {
		id: passwordId,
		type: "password",
		autocomplete: "current-password",
	})
	// Always rendered so screen readers announce failures reliably.
	const errorNote = el("p", {
		role: "alert",
		class: "text-primary mt-4 text-sm font-bold",
	})
	const cancel = el("button", { type: "button", class: "button-secondary" }, [
		"Cancel",
	])
	const submit = el("button", { type: "submit", class: "button-primary" }, [
		"Enable sync",
	])

	const form = el("form", {}, [
		el("h2", { id: titleId, class: "mt-0 mb-2 text-lg font-black" }, [
			"Enable sync",
		]),
		el("p", { class: `${MUTED} mb-5 text-sm font-bold` }, [
			"Required to log from this browser — reading works without it.",
		]),
		el("div", {}, [
			el("label", { for: passwordId }, ["Sync password"]),
			password,
		]),
		errorNote,
		el("div", { class: "mt-6 grid grid-cols-2 gap-3" }, [cancel, submit]),
	])
	const dialog = el("dialog", { "aria-labelledby": titleId }, [form])

	// Esc closes the dialog without passing here, so opening it resets too.
	const reset = () => {
		password.value = ""
		errorNote.textContent = ""
		submit.disabled = false
	}
	const finish = (authenticated: boolean) => {
		dialog.close()
		reset()
		onFinished(authenticated)
	}
	cancel.addEventListener("click", () => finish(false))

	form.addEventListener("submit", async (event) => {
		event.preventDefault()
		if (!password.value) {
			errorNote.textContent = "Type the sync password, or dismiss this."
			return
		}
		submit.disabled = true
		const auth = await requestSyncToken(password.value)
		if (auth === "ok") {
			await sync()
			finish(true)
			return
		}
		// Dismissed mid-request: sync simply stays off.
		if (dialog.open) {
			errorNote.textContent =
				auth === "unauthorized"
					? "Wrong password — sync stays off."
					: "Couldn't reach sync — try again."
			submit.disabled = false
		}
	})

	return {
		element: dialog,
		open: () => {
			reset()
			dialog.showModal()
		},
	}
}
