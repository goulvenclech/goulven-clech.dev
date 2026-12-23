const SIGNED_IN = "signed-in"

const REFUSALS: Record<number, string> = {
	401: "Wrong password.",
	429: "Too many tries: wait a minute, then try again.",
}

const UNREACHABLE = "Couldn't check the password. Try again."

async function signIn(password: string): Promise<string | null> {
	try {
		const response = await fetch("/api/catalogue/sign-in", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ password }),
		})
		if (response.ok) return null
		console.error(`Failed to sign in: HTTP ${response.status}`)
		return REFUSALS[response.status] ?? UNREACHABLE
	} catch (error) {
		console.error("Failed to sign in:", error)
		return UNREACHABLE
	}
}

export function initSignInDialog(
	dialog: HTMLDialogElement,
): () => Promise<boolean> {
	const form = dialog.querySelector("form")!
	const password = dialog.querySelector<HTMLInputElement>("#password")!
	const message = dialog.querySelector<HTMLElement>("[role=alert]")!
	const submitButton = dialog.querySelector<HTMLButtonElement>("[type=submit]")!
	const cancelButton = dialog.querySelector<HTMLButtonElement>("[type=button]")!

	form.addEventListener("submit", async (event) => {
		event.preventDefault()
		submitButton.disabled = true
		message.textContent = ""
		const failure = await signIn(password.value)
		submitButton.disabled = false
		if (!failure) {
			dialog.close(SIGNED_IN)
			return
		}
		message.textContent = failure
		password.focus()
		password.select()
	})
	cancelButton.addEventListener("click", () => dialog.close())

	return () =>
		new Promise((resolve) => {
			dialog.returnValue = ""
			// An answer that came after a cancel may have left one.
			message.textContent = ""
			dialog.addEventListener(
				"close",
				() => {
					form.reset()
					resolve(dialog.returnValue === SIGNED_IN)
				},
				{ once: true },
			)
			dialog.showModal()
		})
}
