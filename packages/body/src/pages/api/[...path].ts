import type { APIRoute } from "astro"
import { handleRequest } from "@goulven-clech/sync-api"
import { backend } from "../../server/backend"

export const prerender = false

export const ALL: APIRoute = ({ request }) => handleRequest(request, backend)
