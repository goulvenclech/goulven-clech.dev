import { pendingCount } from "../logStore"
import { el } from "./dom"
import { loginDialog } from "./loginDialog"
import { syncToken } from "./sync"

/**
 * Fills `slot` when entries wait with no token to send them. Only a signed-in
 * browser can write any, so the server refused its token since.
 */
export async function fillSignInNotice(
	slot: HTMLElement,
	onSignedIn: () => void,
): Promise<void> {
	if (syncToken() !== null || (await pendingCount()) === 0) {
		slot.replaceChildren()
		return
	}
	const login = loginDialog((authenticated) => {
		if (authenticated) onSignedIn()
	})
	const open = el(
		"button",
		{ type: "button", class: "button-secondary mt-3" },
		["Enable sync"],
	)
	open.addEventListener("click", login.open)
	slot.replaceChildren(
		el("p", { role: "alert", class: "text-primary mt-8 text-sm font-bold" }, [
			"Some entries haven't synced. Enter the sync password again to send them.",
		]),
		open,
		login.element,
	)
}
