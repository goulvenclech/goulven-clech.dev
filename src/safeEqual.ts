import { createHash, timingSafeEqual } from "node:crypto"

/** Length-independent comparison: hash both sides before timingSafeEqual. */
export function safeEqual(a: string, b: string): boolean {
	const digest = (value: string) => createHash("sha256").update(value).digest()
	return timingSafeEqual(digest(a), digest(b))
}
