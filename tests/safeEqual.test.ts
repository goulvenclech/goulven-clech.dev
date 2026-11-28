// @vitest-environment node
import { describe, expect, it } from "vitest"
import { safeEqual } from "../src/safeEqual"

describe("safeEqual", () => {
	it("compares strings of any lengths without throwing", () => {
		expect(safeEqual("abc", "abc")).toBe(true)
		expect(safeEqual("abc", "abcd")).toBe(false)
		expect(safeEqual("", "abc")).toBe(false)
	})
})
