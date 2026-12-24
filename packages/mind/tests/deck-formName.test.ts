import { describe, expect, it } from "vitest"
import { formName } from "$src/deck/formName"

describe("formName", () => {
	it.each([
		["entry", "the basic form"],
		["inv", "the basic form"],
		["inf", "the basic form"],
		["sg nom", "the basic form"],
		["pl nom", "the plural"],
		["sg par", "the partitive"],
		["pl par", "the plural partitive"],
		["prs sg1", "the present minä form"],
		["pst pl3", "the past he form"],
		["cnd sg1 ko", "the conditional minä form, as a question"],
		["prs pass", "the present passive"],
		["neg", "the negative form"],
		["sg3", "the hän form"],
		["imp sg2", "the command form"],
		["nut sg", "the past participle"],
	])("names %s", (label, name) => {
		expect(formName(label)).toBe(name)
	})

	it("reads the marks in any order", () => {
		expect(formName("ine sg")).toBe(formName("sg ine"))
	})

	it("adds a sense only to the cases that keep it across the pack", () => {
		expect(formName("sg ine")).toBe("the inessive (in)")
		expect(formName("pl ill")).toBe("the plural illative (into)")
		for (const mark of ["ela", "ade", "abl", "all", "gen", "par", "ess", "tra"])
			expect(formName(`sg ${mark}`)).not.toContain("(")
	})

	it.each([
		"sg nom poss1sg",
		"sg gen cmp",
		"ma ill",
		"imp pl2",
		"e",
		"",
		"xyz",
	])("leaves « %s » without a name rather than guess one", (label) => {
		expect(formName(label)).toBeNull()
	})
})
