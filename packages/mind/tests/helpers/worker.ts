/**
 * The Worker's side of the HTTP contract, in memory: rowids, pages, token,
 * idempotence by id. `answer` short-circuits a request to stage a failure.
 */
export function fakeWorker({
	page = 500,
	token = "good-token",
}: { page?: number; token?: string } = {}) {
	const rows: { rowid: number; entry: { id: string } }[] = []
	const requests: {
		method: string
		/** As the client wrote it, before any origin was added. */
		address: string
		url: URL
		authorization?: string
	}[] = []
	const json = (body: unknown, status = 200) =>
		new Response(JSON.stringify(body), { status })

	const worker = {
		rows,
		requests,
		token,
		answer: undefined as
			((method: string, url: URL) => Response | undefined) | undefined,
		insert(...entries: { id: string }[]) {
			let inserted = 0
			for (const entry of entries) {
				if (rows.some((row) => row.entry.id === entry.id)) continue
				rows.push({ rowid: (rows.at(-1)?.rowid ?? 0) + 1, entry })
				inserted++
			}
			return inserted
		},
		async fetch(input: string, init: RequestInit = {}): Promise<Response> {
			// The client names no origin: the site and its API share one.
			const url = new URL(input, "https://mind.example")
			const method = init.method ?? "GET"
			const authorization =
				new Headers(init.headers).get("authorization") ?? undefined
			requests.push({ method, address: input, url, authorization })
			const staged = worker.answer?.(method, url)
			if (staged) return staged

			if (url.pathname === "/api/auth") {
				const { password } = JSON.parse(String(init.body))
				return password === "secret"
					? json({ token: worker.token })
					: json({ error: "Unauthorized" }, 401)
			}
			if (authorization !== `Bearer ${worker.token}`)
				return json({ error: "Unauthorized" }, 401)
			if (method === "POST") {
				const { entries } = JSON.parse(String(init.body))
				if (entries.length === 0 || entries.length > 500)
					return json({ error: "Bad Request" }, 400)
				return json({ inserted: worker.insert(...entries) }, 201)
			}
			const since = Number(url.searchParams.get("since"))
			const after = rows.filter(({ rowid }) => rowid > since).slice(0, page)
			return json({
				entries: after.map(({ entry }) => entry),
				cursor: after.at(-1)?.rowid ?? since,
				max: rows.at(-1)?.rowid ?? 0,
				anchor: rows.find(({ rowid }) => rowid === since)?.entry.id ?? null,
			})
		},
	}
	return worker
}
