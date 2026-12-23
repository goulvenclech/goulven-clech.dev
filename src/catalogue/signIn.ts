import type { AstroCookies } from "astro"
import { derivePasswordToken } from "$src/passwordToken"
import { safeEqual } from "$src/safeEqual"

const COOKIE = "catalogue-sign-in"
/** The longest browsers keep a cookie. */
const MAX_AGE = 400 * 24 * 60 * 60

const expectedToken = () =>
	derivePasswordToken(
		"catalogue-sign-in-v1",
		import.meta.env.BODY_SYNC_SECRET,
		import.meta.env.CATALOGUE_PASSWORD,
	)

export function rememberSignIn(cookies: AstroCookies): void {
	cookies.set(COOKIE, expectedToken(), {
		httpOnly: true,
		secure: true,
		sameSite: "strict",
		path: "/api/catalogue/reviews",
		maxAge: MAX_AGE,
	})
}

export function isSignedIn(cookies: AstroCookies): boolean {
	const token = cookies.get(COOKIE)?.value
	return token !== undefined && safeEqual(token, expectedToken())
}
