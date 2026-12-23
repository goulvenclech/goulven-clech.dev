import { describe, expect, it } from "vitest"
import { foldReviews } from "$src/log/reviews"
import { correctionOf, review, uuid } from "./helpers/log"

const failed = review("2026-01-01", { id: uuid(1), grade: "again" })

describe("foldReviews", () => {
	it("orders by instant, then by id, whatever the order of arrival", () => {
		const late = review("2026-01-02", { id: uuid(1) })
		const tiedFirst = review("2026-01-01", { id: uuid(2) })
		const tiedSecond = review("2026-01-01", { id: uuid(3) })
		const expected = [tiedFirst, tiedSecond, late]
		expect(foldReviews([late, tiedSecond, tiedFirst])).toEqual(expected)
		expect(foldReviews([tiedFirst, late, tiedSecond])).toEqual(expected)
	})

	it("orders instants written with different precisions", () => {
		const whole = review("2026-01-01", { at: "2026-01-01T12:00:00Z" })
		const half = review("2026-01-01", { at: "2026-01-01T12:00:00.500Z" })
		expect(foldReviews([half, whole])).toEqual([whole, half])
	})

	it("reads a corrected review as passed and drops the correction", () => {
		expect(foldReviews([failed, correctionOf(failed.id)])).toEqual([
			{ ...failed, grade: "good" },
		])
	})

	it("applies a correction that arrives before its review", () => {
		expect(foldReviews([correctionOf(failed.id), failed])[0].grade).toBe("good")
	})

	it("is unmoved by orphan, repeated and pointless corrections", () => {
		const passed = review("2026-01-02", { id: uuid(2) })
		expect(
			foldReviews([
				failed,
				passed,
				correctionOf(failed.id),
				correctionOf(failed.id),
				correctionOf(passed.id),
				correctionOf(uuid(999)),
			]),
		).toEqual([{ ...failed, grade: "good" }, passed])
	})
})
