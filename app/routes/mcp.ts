import { handleMcpRequest, methodNotAllowed } from '#app/utils/mcp.server.ts'
import { type Route } from './+types/mcp.ts'

/** The MCP endpoint for agents. See handleMcpRequest. */
export async function action({ request }: Route.ActionArgs) {
	return handleMcpRequest(request)
}

// Stateless mode has no server-to-client stream to open with GET
export function loader() {
	return methodNotAllowed()
}
