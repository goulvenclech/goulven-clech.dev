const encoder = new TextEncoder()

function hmacKey(secret: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		"raw",
		secret,
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign", "verify"],
	)
}

/**
 * A leaked token reveals nothing about the password, and rotating the secret or
 * the password revokes every token. `purpose` keeps a token issued for one use
 * from opening another.
 */
export async function deriveSyncToken(
	purpose: string,
	secret: string,
	password: string,
): Promise<string> {
	const mac = await crypto.subtle.sign(
		"HMAC",
		await hmacKey(encoder.encode(secret)),
		encoder.encode(`${purpose}:${password}`),
	)
	return Array.from(new Uint8Array(mac), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("")
}

/**
 * Compares MACs under a throwaway key, so timing tells nothing about either
 * string or its length. `crypto.subtle.timingSafeEqual` only exists in workerd.
 */
export async function safeEqual(a: string, b: string): Promise<boolean> {
	const key = await hmacKey(crypto.getRandomValues(new Uint8Array(32)))
	const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(a))
	return crypto.subtle.verify("HMAC", key, mac, encoder.encode(b))
}

export function bearerToken(request: Request): string | null {
	const header = request.headers.get("authorization")
	return header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : null
}
