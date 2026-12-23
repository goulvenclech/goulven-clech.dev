import type { Emotion } from "$src/catalogue/apiTypes"
import {
	ERA_RANGES,
	pickRandomFreeDate,
	todayIsoDay,
	type DateMode,
} from "$src/catalogue/date"
import { initSignInDialog } from "./signInDialog"

const MAX_EMOTIONS = 3

const REFUSALS: Record<number, string> = {
	400: "Review not saved. Check every field, then submit again.",
	401: "Review not saved: this browser isn't signed in. Submit again to enter the password.",
	404: "Review not saved. Nothing matches this source ID: check the ID and the source.",
	429: "Review not saved. Too many tries: wait a minute, then submit again.",
}

const UNCONFIRMED =
	"The server didn't confirm the save. Check the catalogue for this review before you submit again."

async function fetchUsedDays(): Promise<Set<string> | null> {
	try {
		const response = await fetch("/api/catalogue/dates")
		if (!response.ok) throw new Error(`HTTP ${response.status}`)
		return new Set<string>(await response.json())
	} catch (error) {
		console.error("Failed to fetch used dates:", error)
		return null
	}
}

function emotionChip({ id, emoji, name }: Emotion): HTMLLabelElement {
	const checkbox = document.createElement("input")
	checkbox.type = "checkbox"
	checkbox.name = "emotions"
	checkbox.value = String(id)
	checkbox.className = "sr-only"

	const chip = document.createElement("label")
	chip.className =
		"has-focus-visible:outline-primary relative has-focus-visible:outline-2 has-focus-visible:outline-offset-3"
	chip.append(checkbox, ` ${emoji} ${name}`)
	return chip
}

async function postReview(review: object): Promise<number | null> {
	try {
		const response = await fetch("/api/catalogue/reviews", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(review),
		})
		if (!response.ok)
			console.error(`Failed to save the review: HTTP ${response.status}`)
		return response.status
	} catch (error) {
		console.error("Failed to save the review:", error)
		return null
	}
}

export function initReviewForm(
	form: HTMLFormElement,
	signInDialog: HTMLDialogElement,
) {
	const askSignIn = initSignInDialog(signInDialog)
	const dateInput = form.querySelector<HTMLInputElement>("#date")!
	const dateMode = form.querySelector<HTMLSelectElement>("#date-mode")!
	const dateMessage = form.querySelector<HTMLElement>("#date-message")!
	const emotionsList = form.querySelector<HTMLElement>("#emotions")!
	const submitButton = form.querySelector<HTMLButtonElement>("[type=submit]")!
	const formMessage = form.querySelector<HTMLElement>("#form-message")!

	async function loadEmotions() {
		try {
			const response = await fetch("/api/catalogue/emotions")
			if (!response.ok) throw new Error(`HTTP ${response.status}`)
			const emotions: Emotion[] = await response.json()
			emotionsList.replaceChildren(
				...emotions
					.sort((a, b) => a.name.localeCompare(b.name))
					.map(emotionChip),
			)
		} catch (error) {
			console.error("Failed to load emotions:", error)
			form.querySelector("#emotions-message")!.textContent =
				"The emotions didn't load. Reload the page."
		}
	}

	// readonly (not disabled) so the value is still submitted with the form.
	function setDateLocked(locked: boolean) {
		dateInput.readOnly = locked
		dateInput.classList.toggle("pointer-events-none", locked)
		dateInput.classList.toggle("opacity-50", locked)
	}

	async function applyDateMode(mode: DateMode) {
		dateMessage.textContent = ""

		if (mode === "custom") {
			setDateLocked(false)
			return
		}

		if (mode === "today") {
			dateInput.value = todayIsoDay()
			setDateLocked(true)
			return
		}

		// Refetched each pick so a just-saved day is excluded.
		const used = await fetchUsedDays()
		if (dateMode.value !== mode) return
		const day = used && pickRandomFreeDate(ERA_RANGES[mode], used)
		if (!day) {
			dateMessage.textContent =
				"Couldn't pick a free date. Choose one yourself."
			dateMode.value = "custom"
			setDateLocked(false)
			return
		}
		dateInput.value = day
		setDateLocked(true)
	}

	// aria-disabled (not disabled) so the button keeps the keyboard focus.
	function setSaving(saving: boolean) {
		submitButton.ariaDisabled = String(saving)
		submitButton.classList.toggle("opacity-50", saving)
	}

	/** Returns why the review isn't saved, or `null` once it is. */
	async function saveReview(review: object): Promise<string | null> {
		formMessage.textContent = "Saving…"
		let status = await postReview(review)
		if (status === 401) {
			formMessage.textContent = ""
			if (await askSignIn()) {
				formMessage.textContent = "Saving…"
				status = await postReview(review)
			}
		}
		if (status === 201) return null
		return (status && REFUSALS[status]) || UNCONFIRMED
	}

	async function submit() {
		if (submitButton.ariaDisabled === "true") return

		const data = new FormData(form)
		const emotions = data.getAll("emotions").map(Number)
		if (emotions.length === 0 || emotions.length > MAX_EMOTIONS) {
			formMessage.textContent = `Choose 1 to ${MAX_EMOTIONS} emotions.`
			return
		}

		setSaving(true)
		const failure = await saveReview({
			date: data.get("date"),
			source: data.get("source"),
			source_id: data.get("source_id"),
			rating: Number(data.get("rating")),
			emotions,
			comment: data.get("comment"),
		})
		setSaving(false)
		formMessage.textContent = failure ?? "Review saved."
		if (failure) return

		form.reset() // resets the mode select to "custom"; the date must match
		applyDateMode("custom")
	}

	dateMode.addEventListener("change", () => {
		applyDateMode(dateMode.value as DateMode)
	})
	form.addEventListener("submit", (event) => {
		event.preventDefault()
		submit()
	})
	loadEmotions()

	submitButton.disabled = false
}
