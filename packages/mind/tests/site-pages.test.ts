import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

// Cloudflare answers an unknown address with the build's 404.html. Without
// one it runs the Worker instead, and those requests count against the plan.
it("has a 404 page for Cloudflare to serve", () => {
	const page = new URL("../src/pages/404.astro", import.meta.url)
	expect(existsSync(fileURLToPath(page))).toBe(true)
})
