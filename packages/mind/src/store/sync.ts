import { LOG_WIRE_VERSION } from "$src/log/schema"
import { apiBase, LOG_PAGE } from "./api"
import {
	clearOutbox,
	mergeEntries,
	outboxEntries,
	pendingCount,
	recordRefusal,
} from "./logStore"

/**
 * IndexedDB stays the source of truth; offline is a normal state, so every
 * network failure is swallowed. Reads and writes both need the token.
 */

const TOKEN_KEY = "mind-sync-token"
const CURSOR_KEY = `mind-sync-cursor-v${LOG_WIRE_VERSION}`
const ABANDONED_KEY = "mind-sync-abandoned"

// 400 is the Worker refusing the data itself. Any other failure (an outage, a
// spent quota, a missing route) says nothing about the entries, which keep
// their place in the queue.
const DATA_REFUSED = 400
const MAX_REFUSALS = 3

// localStorage can be absent or throw (private modes); sync then stays off.
const storageGet = (key: string): string | null => {
	try {
		return localStorage.getItem(key)
	} catch {
		return null
	}
}
const storageSet = (key: string, value: string): void => {
	try {
		localStorage.setItem(key, value)
	} catch {}
}
const storageRemove = (key: string): void => {
	try {
		localStorage.removeItem(key)
	} catch {}
}

/** Present means a lesson may open; the server has the last word. */
export const syncToken = (): string | null => storageGet(TOKEN_KEY)

/** A login finished while the request was out must survive its 401. */
const dropToken = (refused: string): void => {
	if (syncToken() === refused) storageRemove(TOKEN_KEY)
}

export type AuthResult = "ok" | "unauthorized" | "rate-limited" | "offline"

export async function requestSyncToken(password: string): Promise<AuthResult> {
	const url = `${apiBase()}/auth`
	const response = await fetch(url, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ password }),
	}).catch(() => null)
	if (response?.status === 401) return "unauthorized"
	if (response?.status === 429) return "rate-limited"
	if (!response?.ok) return "offline"
	const body: unknown = await response.json().catch(() => null)
	const token = (body as { token?: unknown } | null)?.token
	if (typeof token !== "string") return "offline"
	storageSet(TOKEN_KEY, token)
	return "ok"
}

/**
 * Entries given up on since the last call. Kept across loads: the push that
 * crosses the limit is usually fired by a screen with nowhere to say so.
 */
export function takeAbandoned(): number {
	const count = abandonedCount()
	storageRemove(ABANDONED_KEY)
	return count
}

function abandonedCount(): number {
	const stored = Number(storageGet(ABANDONED_KEY) ?? 0)
	return Number.isInteger(stored) && stored > 0 ? stored : 0
}

export interface SyncResult {
	/** Entries this device did not have; the log must be replayed. */
	pulled: number
	pushed: number
	/** Entries still waiting to be pushed. */
	pending: number
	/** No valid token: nothing was sent or received until the next login. */
	authRequired: boolean
	/** The server refused or failed a push; the entries stay local. */
	rejected: boolean
	/** Entries given up on after too many refusals; they stay local for good. */
	abandoned: number
	/** The backend could not be reached, or could not answer a pull. */
	offline: boolean
}

/** Push and pull are independent: a failing push must never block a pull. */
export async function sync(): Promise<SyncResult> {
	const url = `${apiBase()}/log`
	const outcome: SyncResult = {
		pulled: 0,
		pushed: 0,
		pending: 0,
		authRequired: false,
		rejected: false,
		abandoned: 0,
		offline: false,
	}
	for (const exchange of [push, pull]) {
		const token = syncToken()
		if (!token) {
			outcome.authRequired = true
			break
		}
		try {
			await exchange(url, token, outcome)
		} catch {
			outcome.offline = true
		}
	}
	outcome.pending = await pendingCount().catch(() => 0)
	return outcome
}

async function push(
	url: string,
	token: string,
	outcome: SyncResult,
): Promise<void> {
	const entries = await outboxEntries()
	for (let start = 0; start < entries.length; start += LOG_PAGE) {
		const batch = entries.slice(start, start + LOG_PAGE)
		const ids = batch.map(({ id }) => id)
		const response = await fetch(url, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				authorization: `Bearer ${token}`,
			},
			body: JSON.stringify({ entries: batch }),
		})
		if (response.status === 401) {
			// A rotated password invalidates the token: ask for it again.
			dropToken(token)
			outcome.authRequired = true
			return
		}
		if (!response.ok) {
			outcome.rejected = true
			if (response.status !== DATA_REFUSED) return
			outcome.abandoned = await recordRefusal(ids, MAX_REFUSALS)
			if (outcome.abandoned > 0)
				storageSet(ABANDONED_KEY, String(abandonedCount() + outcome.abandoned))
			return
		}
		await clearOutbox(ids)
		outcome.pushed += batch.length
	}
}

async function pull(
	url: string,
	token: string,
	outcome: SyncResult,
): Promise<void> {
	let cursor = Number(storageGet(CURSOR_KEY) ?? 0)
	if (!Number.isInteger(cursor) || cursor < 0) cursor = 0
	for (;;) {
		const response = await fetch(`${url}?since=${cursor}`, {
			headers: { authorization: `Bearer ${token}` },
		})
		if (response.status === 401) {
			dropToken(token)
			outcome.authRequired = true
			return
		}
		if (!response.ok) throw new Error(`pull failed (${response.status})`)
		const body = (await response.json()) as {
			entries: unknown[]
			cursor: number
			max: number
		}
		const next = Number(body.cursor)
		const max = Number(body.max)
		if (body.entries.length === 0 && cursor > 0 && cursor > max) {
			// The server log was rebuilt and rowids restarted below the cursor:
			// re-pull from scratch, the by-id union converges.
			cursor = 0
			storageSet(CURSOR_KEY, "0")
			continue
		}
		outcome.pulled += await mergeEntries(body.entries)
		// A malformed response (NaN compares false) or a cursor that stops
		// advancing must end the loop, and never be persisted.
		if (!Number.isFinite(next) || !Number.isFinite(max) || next <= cursor)
			return
		cursor = next
		storageSet(CURSOR_KEY, String(cursor))
		if (cursor >= max) return
	}
}
