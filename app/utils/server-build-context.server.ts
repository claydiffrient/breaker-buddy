import { remember } from '@epic-web/remember'
import { createContext, type ServerBuild } from 'react-router'

export type ServerBuildResult = { error: unknown; build: ServerBuild }

/**
 * Router context holding the server build, set by the express server in
 * `getLoadContext`. The server and the app are bundled separately, so the
 * context object is kept on `globalThis` (via `remember`) to make sure both
 * sides use the same instance.
 */
export const serverBuildContext = remember('serverBuildContext', () =>
	createContext<Promise<ServerBuildResult>>(),
)
