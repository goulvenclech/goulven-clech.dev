import { createHmac } from "node:crypto"

/**
 * A leaked token reveals nothing about the shared password. Rotating the
 * secret or CATALOGUE_PASSWORD revokes every token.
 * `purpose` keeps a token issued for one use from opening another.
 */
export function derivePasswordToken(
	purpose: string,
	secret: string,
	password: string,
): string {
	if (!secret) throw new Error("BODY_SYNC_SECRET is not configured")
	// An unset password would match an empty one.
	if (!password) throw new Error("CATALOGUE_PASSWORD is not configured")
	return createHmac("sha256", secret)
		.update(`${purpose}:${password}`)
		.digest("hex")
}
