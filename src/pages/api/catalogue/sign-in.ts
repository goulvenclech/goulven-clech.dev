import type { APIContext } from "astro"
import { json } from "$src/apiResponse"
import { rememberSignIn } from "$src/catalogue/signIn"
import { safeEqual } from "$src/safeEqual"

export const prerender = false

export async function POST({
	request,
	cookies,
}: APIContext): Promise<Response> {
	// Parsed outside the main try so a malformed body is a 400, not a 500.
	let body
	try {
		body = await request.json()
	} catch (err) {
		// Warn, not error: any anonymous caller can trigger this before auth.
		console.warn("POST /sign-in could not read the body:", err)
		return json({ error: "Bad Request" }, 400)
	}

	try {
		const password = (body as { password?: unknown })?.password
		if (
			typeof password !== "string" ||
			!safeEqual(password, import.meta.env.CATALOGUE_PASSWORD)
		)
			return json({ error: "Unauthorized" }, 401)

		rememberSignIn(cookies)
		return json({ ok: true }, 200, "no-store")
	} catch (err) {
		console.error("POST /sign-in failed:", err)
		return json({ error: "Server error" }, 500)
	}
}
