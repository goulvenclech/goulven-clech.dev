/**
 * One IPv6 subscriber holds at least a /64, so counting whole addresses would
 * hand out a fresh budget for each.
 */
export function clientKey(request: Request): string {
	const ip = request.headers.get("cf-connecting-ip") ?? "unknown"
	// The dot is for IPv4-mapped addresses, which all share the prefix ::ffff.
	if (!ip.includes(":") || ip.includes(".")) return ip

	// The URL parser gives every spelling of an address the same form.
	const canonical = new URL(`http://[${ip}]/`).hostname.slice(1, -1)
	const [head, tail = ""] = canonical
		.split("::")
		.map((side) => side.split(":").filter(Boolean))
	const zeros = Array<string>(8 - head.length - tail.length).fill("0")
	return [...head, ...zeros, ...tail].slice(0, 4).join(":")
}
