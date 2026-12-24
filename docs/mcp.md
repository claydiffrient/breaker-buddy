# Connecting AI agents (MCP)

Breaker Buddy serves a [Model Context Protocol](https://modelcontextprotocol.io)
endpoint at `/mcp`, so an agent such as Claude Code can read and change your
panels, breakers and fixtures. Every change goes through the same validation and
ownership checks as the web forms, and an agent only ever sees the data of the
user whose token it holds.

## 1. Create a token

Sign in, open **Settings → Profile → Manage API tokens for agents**, name the
token after the agent that will use it, and select **Create token**. Copy the
token (it starts with `bb_`) straight away: Breaker Buddy only stores a hash of
it and can't show it again. The same page shows when each token was last used
and lets you revoke it.

## 2. Add the server to your agent

The endpoint uses the Streamable HTTP transport and expects the token as a
bearer header. For Claude Code:

```sh
claude mcp add --transport http breaker-buddy \
  https://<your-breaker-buddy-host>/mcp \
  --header "Authorization: Bearer bb_..."
```

The token page prints this command with your server's address filled in.

Other MCP clients need the URL and an `Authorization: Bearer <token>` header.
The agent must be able to reach the server: with the Tailscale setup in
[self-hosting.md](./self-hosting.md), that means a machine on your tailnet.
Cloud-hosted clients (such as claude.ai connectors) can't reach a tailnet-only
server.

## Tools

| Tool             | What it does                                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------- |
| `list_panels`    | Every panel, with its size, rating and what feeds it                                                                 |
| `get_panel`      | One panel's breakers and fixtures, size warnings and load estimate                                                   |
| `search`         | Panels, breakers and fixtures (by name or room) matching some text, including fixtures whose breaker isn't known yet |
| `list_rooms`     | Every room, with the breakers and fixtures that serve it                                                             |
| `create_panel`   | Add a panel (sizes default to the web form's)                                                                        |
| `update_panel`   | Change a panel; only the fields passed change                                                                        |
| `delete_panel`   | Delete an empty panel                                                                                                |
| `create_breaker` | Add a breaker at a slot (any type, including tandems and feeders)                                                    |
| `update_breaker` | Change a breaker; only the fields passed change                                                                      |
| `move_breaker`   | Move a breaker to another slot, or swap it with the one there                                                        |
| `delete_breaker` | Remove a breaker and its fixtures                                                                                    |
| `create_fixture` | Add a fixture to a breaker, optionally with a room and watts                                                         |
| `update_fixture` | Change a fixture's name, room, watts or breaker                                                                      |
| `delete_fixture` | Delete a fixture                                                                                                     |

Panels and breakers include their notes, and the create and update tools can set
them. Photos can only be seen and added in the web app.

## How it works

- `app/routes/mcp.ts` is the route; `app/utils/mcp.server.ts` defines the tools.
  The server is stateless: each POST builds a server bound to the token's user.
  GET returns 405, since there's no server-to-client stream.
- The tools call `app/utils/panels.server.ts`, which the web routes use too.
- `search` uses `app/utils/search.server.ts`, which the app's `/search` page
  uses too.
- Tokens live in the `ApiToken` table as SHA-256 hashes
  (`app/utils/api-token.server.ts`). Deleting a user deletes their tokens.
- Requests from a browser on another origin are refused, and POSTs to `/mcp`
  share the app's general rate limit (100 a minute per IP in production).
