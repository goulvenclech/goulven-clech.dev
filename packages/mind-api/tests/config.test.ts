import { expect, it } from "vitest"
import config from "../cloudflare.config"

const { worker } = await config({ isPreview: true, mode: undefined })

it("keeps a preview away from production", () => {
	expect(worker.name).toBe("mind-preview")
	expect(worker.domains).toEqual([])
	expect(Object.keys(worker.env)).toEqual(["AUTH_RATE_LIMIT"])
})
