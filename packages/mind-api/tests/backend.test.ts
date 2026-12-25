import { expect, it } from "vitest"
import { memoryWorker } from "./memoryWorker"

it("keeps the token that every device holds, and its log private", async () => {
	const { env, fetch } = memoryWorker()
	const signIn = await fetch("/api/auth", {
		method: "POST",
		body: JSON.stringify({ password: env.CATALOGUE_PASSWORD }),
	})
	// Another value would sign them all out.
	const token =
		"5299f23aa6240e52cdd4cae37969edfc6b2b3e4e03755e56517c0aa7499aa47a"
	expect(await signIn.json()).toEqual({ token })

	expect((await fetch("/api/log")).status).toBe(401)
	const headers = { authorization: `Bearer ${token}` }
	expect((await fetch("/api/log", { headers })).status).toBe(200)
})
