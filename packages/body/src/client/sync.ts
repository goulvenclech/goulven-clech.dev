import {
	clearOutbox,
	mergeEntries,
	outboxEntries,
	pendingCount,
	recordPushFailure,
} from "../logStore"
import { LOG_WIRE_VERSION } from "../schemas"

/**
 * IndexedDB stays the source of truth; offline is a normal state, so every
 * network failure is swallowed.
 */

/** The server refuses a bigger batch. */
export const LOG_PAGE = 500

const TOKEN_KEY = "body-sync-token"
const CURSOR_KEY = `body-sync-cursor-v${LOG_WIRE_VERSION}`
const ABANDONED_KEY = "body-sync-abandoned"
// Only a 400 refuses the data itself: a moved route or an outage must not cost
// an entry.
const PUSH_ATTEMPTS = 3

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

export const syncToken = (): string | null => storageGet(TOKEN_KEY)

/**
 * Entries given up on since the last call. Kept across loads: the push that
 * crosses the limit is usually fired by a screen with nowhere to say so.
 */
export function takeAbandoned(): number {
	const stored = Number(storageGet(ABANDONED_KEY) ?? 0)
	storageRemove(ABANDONED_KEY)
	return Number.isInteger(stored) && stored > 0 ? stored : 0
}

export type AuthResult = "ok" | "unauthorized" | "offline"

export async function requestSyncToken(password: string): Promise<AuthResult> {
	const response = await fetch("/api/auth", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ password }),
	}).catch(() => null)
	if (!response) return "offline"
	if (response.status === 401) return "unauthorized"
	if (!response.ok) return "offline"
	const body: unknown = await response.json().catch(() => null)
	const token = (body as { token?: unknown } | null)?.token
	if (typeof token !== "string") return "offline"
	storageSet(TOKEN_KEY, token)
	return "ok"
}

export interface SyncResult {
	pulled: number
	pushed: number
	pending: number
	/** True when the server refused a batch; the entries stay local. */
	rejected: boolean
	/** Entries given up on after too many refusals; they stay local for good. */
	abandoned: number
	/** True when the backend could not be reached at all. */
	offline: boolean
}

/** Push and pull are independent: a failing push must never block a pull. */
export async function sync(): Promise<SyncResult> {
	let pushed = 0
	let rejected = false
	let abandoned = 0
	let offline = false
	try {
		;({ pushed, rejected, abandoned } = await push())
	} catch {
		offline = true
	}
	let pulled = 0
	try {
		pulled = await pull()
	} catch {
		offline = true
	}
	const pending = await pendingCount().catch(() => 0)
	return { pulled, pushed, pending, rejected, abandoned, offline }
}

async function push(): Promise<{
	pushed: number
	rejected: boolean
	abandoned: number
}> {
	const entries = await outboxEntries()
	const token = syncToken()
	if (entries.length === 0 || !token)
		return { pushed: 0, rejected: false, abandoned: 0 }

	let pushed = 0
	for (let start = 0; start < entries.length; start += LOG_PAGE) {
		const batch = entries.slice(start, start + LOG_PAGE)
		const response = await fetch("/api/log", {
			method: "POST",
			headers: {
				"content-type": "application/json",
				authorization: `Bearer ${token}`,
			},
			body: JSON.stringify({ entries: batch }),
		})
		if (response.status === 401) {
			// The password or the secret changed: the screens ask for it again.
			storageRemove(TOKEN_KEY)
			return { pushed, rejected: false, abandoned: 0 }
		}
		if (!response.ok) {
			const abandoned =
				response.status === 400
					? await recordPushFailure(
							batch.map((entry) => entry.id),
							PUSH_ATTEMPTS,
						)
					: 0
			if (abandoned > 0)
				storageSet(
					ABANDONED_KEY,
					String(Number(storageGet(ABANDONED_KEY) ?? 0) + abandoned),
				)
			return { pushed, rejected: true, abandoned }
		}
		await clearOutbox(batch.map((entry) => entry.id))
		pushed += batch.length
	}
	return { pushed, rejected: false, abandoned: 0 }
}

async function pull(): Promise<number> {
	let cursor = Number(storageGet(CURSOR_KEY) ?? 0)
	if (!Number.isInteger(cursor) || cursor < 0) cursor = 0
	let added = 0
	for (;;) {
		const response = await fetch(`/api/log?since=${cursor}`)
		if (!response.ok) throw new Error(`pull failed (${response.status})`)
		const body = (await response.json()) as {
			entries: unknown[]
			cursor: number
			max: number
		}
		if (body.entries.length === 0 && cursor > Number(body.max)) {
			// The server log was rebuilt and rowids restarted below the cursor:
			// re-pull from scratch — the by-id union converges.
			cursor = 0
			storageSet(CURSOR_KEY, "0")
			continue
		}
		added += await mergeEntries(body.entries)
		const next = Number(body.cursor)
		const max = Number(body.max)
		// A malformed response (NaN compares false) or a cursor that stops
		// advancing must end the loop, and never be persisted.
		if (!Number.isFinite(next) || !Number.isFinite(max) || next <= cursor)
			return added
		cursor = next
		storageSet(CURSOR_KEY, String(cursor))
		if (cursor >= max) return added
	}
}
