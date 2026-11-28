/**
 * The MCP package cannot import site modules, so it mirrors a few small tables
 * and the to-do view by hand. These assertions are the only guard against
 * those mirrors drifting.
 */
import { describe, it, expect } from "vitest"

import {
	PAGE_SIZE,
	RATING_LABELS,
	selectTodoItems,
	TYPE_TO_SOURCE,
} from "../packages/catalogue-mcp/src/catalogue"
import { DEFAULT_SORT } from "../src/components/catalogue/todoFilters"
import { MAX_LIMIT } from "../src/catalogue/reviewQueries"
import { ratingLabels, sourceNouns } from "../src/catalogue/reviewUtils"
import {
	filterTodoItems,
	sortTodoItems,
	type TodoItem,
	type TodoStatus,
} from "../src/catalogue/todo"

describe("MCP mirrored tables", () => {
	it("keeps the MCP rating labels identical to the site's", () => {
		expect(RATING_LABELS).toStrictEqual(ratingLabels)
	})

	it("maps the MCP media types onto exactly the site's review sources", () => {
		expect(Object.values(TYPE_TO_SOURCE).sort()).toStrictEqual(
			Object.keys(sourceNouns).sort(),
		)
	})

	it("keeps the MCP page size equal to the reviews API page cap", () => {
		expect(PAGE_SIZE).toBe(MAX_LIMIT)
	})
})

describe("MCP to-do view", () => {
	const entry = (
		name: string,
		year: number | null,
		done: boolean,
		meta?: string,
	): TodoItem => ({
		id: name,
		name,
		year,
		poster: null,
		done,
		emoji: null,
		href: `/${name}`,
		meta,
	})
	// Out of order, with a reverse-alphabetical year tie, an unknown year, and a
	// BCE work.
	const items = [
		entry("Persepolis", 2007, false, "Animation | Marjane Satrapi"),
		entry("Oresteia", -458, true, "Tragedy | Aeschylus"),
		entry("Spirited Away", 2001, false, "Animation | Hayao Miyazaki"),
		entry("Amélie", 2001, true, "Comedy"),
		entry("Untitled", null, false),
		entry("Akira", 1988, false, "Animation | Katsuhiro Otomo"),
	]

	it.each<{ status?: TodoStatus; query?: string }>([
		{},
		{ status: "todo" },
		{ status: "done" },
		{ query: " animation " },
		{ status: "todo", query: "MIYAZAKI" },
	])("matches the website's default view for %o", (filter) => {
		expect(selectTodoItems(items, filter)).toStrictEqual(
			sortTodoItems(filterTodoItems(items, filter), DEFAULT_SORT),
		)
	})
})
