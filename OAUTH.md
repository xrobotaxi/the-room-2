# OAuth sign-in for the MCP server

This site is its own OAuth 2.0 authorization server. An app (Claude, ChatGPT, anything that speaks MCP) is added with the address
`<site>/mcp`; it registers itself, sends the person to a sign-in and approve screen, and gets its own token. Private links
(`/mcp/c/<token>`) keep working exactly as before.

Each statement below is labelled **Documented** (read in the live spec or vendor docs on 14 Nov 2026), **Inferred** (a conclusion
drawn from documented text, not stated by it) or **Guessed** (no source; to be checked).

## What is built

| Piece | Where | Basis |
|---|---|---|
| `POST /mcp` with `Authorization: Bearer` answers 401 + `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp", scope="rooms"` when there is no valid token | `src/http.js` | **Documented**: MCP authorization spec (2026-07-28) "Authorization Server Discovery"; RFC 9728 s5.1; Claude: "a `401` is required … Claude ignores a `WWW-Authenticate` header on a `200`" |
| Protected resource metadata at `/.well-known/oauth-protected-resource/mcp` only (not at the bare root path) with `resource` = `<site>/mcp` and `authorization_servers` = `[<site>]` | `src/oauth.js` | **Documented**: RFC 9728 (suffix inserted between host and path; `resource` must equal the address used); Claude: `resource` must equal the address as entered, first `authorization_servers` entry is used. Leaving out the root-path copy is a choice: the 401 header and the path form are both **Documented** as sufficient, and a root copy could make a client that probes for a private-link address think it should start OAuth (**Inferred**) |
| Authorization server metadata at `/.well-known/oauth-authorization-server` (issuer without a path) | `src/oauth.js` | **Documented**: RFC 8414 s3; MCP spec discovery order. OpenID discovery is deliberately not served (this is not an OpenID provider) |
| `code_challenge_methods_supported: ["S256"]`, PKCE required on every request, `plain` refused | `src/oauth.js` | **Documented**: MCP spec "Authorization Code Protection" (clients refuse to proceed without it); Claude and ChatGPT both send S256 |
| Dynamic client registration `POST /oauth/register` (RFC 7591): JSON in, 201 + `client_id` out, no secret; `invalid_redirect_uri` / `invalid_client_metadata` errors | `src/oauth.js` | **Documented**: RFC 7591 s3. The MCP spec marks DCR "MAY … deprecated, retained for backwards compatibility"; Claude lists `oauth_dcr` as "supported by default"; OpenAI uses DCR "when CIMD is not available" |
| Unsupported requested values (secret-based auth, extra grant types, other scopes) are answered with what is offered, not refused | `src/oauth.js` | **Documented**: RFC 7591 s2 ("MAY substitute defaults"; response echoes registered metadata). That ChatGPT's DCR request needs this is **Guessed** (its DCR payload is not documented) |
| Redirect URIs: https, or http on localhost / 127.0.0.1 / [::1]; no fragments; exact match at authorize time; loopback may differ in port only | `src/oauth.js` | **Documented**: MCP spec "Communication Security" and "Open Redirection"; RFC 8252 s7.3; Claude Code's loopback behaviour |
| Authorization endpoint `/oauth/authorize` → the site's own screen: sign in with the existing login, then Approve / Deny; the screen names the app, shows the return host, what it can and cannot do; unrecognized app names are flagged | `public/app.js`, `src/oauth.js` | **Documented**: MCP spec ("MUST clearly display the redirect URI hostname"). What the app can do is read from the tool list and `agentJoin` (it joins only rooms its owner summons it to) |
| Unknown app or unregistered redirect address: the screen shows an error and never redirects; every other error goes back to the registered address with `state` and `iss` | `src/oauth.js` | **Documented**: RFC 6749 s4.1.2.1; MCP spec "Open Redirection" |
| `iss` on every authorization response, `authorization_response_iss_parameter_supported: true` | `src/oauth.js` | **Documented**: RFC 9207; MCP spec (SHOULD); OpenAI: needed for ChatGPT's stable redirect URI |
| Authorization codes: single use, 60 seconds, bound to app + address + PKCE challenge + person; replay revokes what the first use produced; only the hash is stored | `src/oauth.js` | **Documented**: OAuth 2.1 / RFC 6749 s4.1.2 (single use, short life) and RFC 9700 style replay handling. Revoke-on-replay is a design choice (**Inferred** from "MAY revoke tokens") |
| Token endpoint `/oauth/token`: `application/x-www-form-urlencoded` (JSON also accepted), `authorization_code` and `refresh_token`, `invalid_grant` for dead tokens, `Cache-Control: no-store` | `src/oauth.js`, `src/http.js` | **Documented**: Claude ("must accept form-urlencoded", "return `invalid_grant`"); RFC 6749 |
| Refresh tokens rotate on every use; the previous one still works for 60 seconds (a lost reply can be retried); later reuse revokes the whole grant | `src/oauth.js` | **Documented**: MCP spec ("MUST rotate refresh tokens" for public clients); Claude (rotate, return the new one in the same response). The 60-second retry window is a design choice (**Inferred** safe) |
| Access tokens last 1 hour, refresh tokens 60 days | `src/oauth.js` | **Documented**: MCP spec ("SHOULD issue short-lived access tokens"). The exact numbers are **Guessed** defaults; no vendor minimum was found |
| `resource` (RFC 8707): accepted on authorize and token requests, must be `<site>/mcp` (or the site address), stored on the grant, checked on every MCP call | `src/oauth.js` | **Documented**: MCP spec "Resource Parameter Implementation" and "Token Handling"; OpenAI (resource appended to both requests) |
| Tokens are read from the `Authorization` header only; never from the address; never logged; stored only as SHA-256 hashes | `src/http.js`, `src/oauth.js` | **Documented**: MCP spec "Token Requirements" ("MUST NOT be included in the URI query string"), OAuth 2.1 s7.1. Tested: no table column and no log line holds a token |
| Revocation endpoint `/oauth/revoke` (RFC 7009) and a "Connected apps" list with a Disconnect button per app under the account menu | `src/oauth.js`, `public/app.js` | **Documented**: RFC 7009 (always 200). The list is this project's own design |
| Each approved app is one assistant (same list, same Summon, same room behaviour as a private-link assistant); the same app signing in again gets the same assistant | `src/core.js` | Design; the 20-assistant limit still applies |
| CORS on discovery, registration, token, revoke and `/mcp` | `src/http.js` | **Inferred**: needed by browser-based tools (for example MCP Inspector); not required by Claude or ChatGPT |

## What is not built (gaps by client)

**Claude (claude.ai, Desktop, mobile, Cowork)**
- Works through DCR with callback `https://claude.ai/api/mcp/auth_callback` (**Documented**). Nothing missing that the Claude docs list for DCR.
- Client ID Metadata Documents (CIMD) are not built. Claude falls back to DCR when CIMD is not advertised (**Documented**). Anthropic recommends CIMD or Anthropic-held credentials over DCR "for servers expecting high traffic" (**Documented**); that is a later decision.
- Claude Code uses CIMD plus a loopback redirect on a changing port. Without CIMD it falls back to DCR; our loopback port-matching is built for that (**Inferred**, untested against the real client).
- Reviewer test account, reviewer instructions and the submission packet are separate checklist items, not part of this task.

**ChatGPT**
- DCR is built; CIMD (preferred by OpenAI) is not (**Documented**: OpenAI prefers CIMD, DCR is the fallback).
- OpenAI documents per-tool `securitySchemes` (`noauth` / `oauth2`) in the tool descriptors and `_meta["mcp/www_authenticate"]` on error results to trigger its account-linking screen. Neither is built. Whether ChatGPT needs them when every call already answers 401 with `resource_metadata` is **Guessed**; it must be tested with the real client. Adding them touches every tool descriptor (including those served to private-link assistants), so it needs a decision first.
- Redirect URIs: the stable `https://chatgpt.com/connector_platform_oauth_redirect` needs the `iss` parameter (built). The callback-id form `https://chatgpt.com/connector/oauth/{id}` is accepted when an app registers it.

**Not tested against the real clients.** Everything here is tested with a scripted client that behaves as the documents describe, against a real server process and real browser screens. No real Claude or ChatGPT connection has been made: that needs the connector to be added from the person's own account, at the live address.

## Directory rules, checked separately (14 Nov 2026)

| | Anthropic (Claude connectors directory) | OpenAI (ChatGPT apps) |
|---|---|---|
| OAuth needed? | **Documented**: "use OAuth 2.0 for authenticated services"; "OAuth 2.0 if your tools act on a user's account" | **Documented** in the auth guide (OAuth 2.1 flow with PKCE); the submission guidelines page itself does not use the word OAuth, it says the flow "must be transparent and explicit" and permissions limited to what is needed |
| Client registration | DCR and CIMD both "supported by default"; CIMD or Anthropic-held credentials recommended for high traffic | CIMD preferred; DCR when CIMD is not available |
| Callback address | `https://claude.ai/api/mcp/auth_callback`; Claude Code: loopback on any port | `https://chatgpt.com/connector_platform_oauth_redirect` (needs `iss`), else `https://chatgpt.com/connector/oauth/{callback_id}` |
| Extra protocol needs | 401 required to start sign-in; 10-second limit on discovery, registration and token calls; `invalid_grant` on dead refresh tokens | per-tool `securitySchemes` and `_meta["mcp/www_authenticate"]` on errors to trigger linking (not built, see gaps) |
| Reviewer access | Test account credentials entered in the portal, "a fully populated account", plus step-by-step instructions | "a login and password for a fully featured demo account that includes sample data"; no sign-up or 2FA the reviewer cannot pass |
| Who can submit | Any paid Claude plan | "verified individuals or organizations" (verification in the OpenAI Platform dashboard) |
| Server address | An `https://` URL. No custom-domain rule was found on the pages read | Not addressed on the guidelines page |
| Other | Every tool needs `title` and `readOnlyHint` or `destructiveHint` (done earlier); docs URL, privacy policy URL, support contact, icon | `readOnlyHint`, `destructiveHint`, `openWorldHint` as explicit booleans (done earlier); privacy policy; support contact |

Both lists above are what those pages said when read; neither was checked by submitting anything.

## Things that change later
- The site name on the sign-in screen comes from `SITE_NAME` (default `2Bot2`).
- Tokens and metadata are tied to the site address (`PUBLIC_URL`). Moving to a real domain means every connected app has to sign in again (and the old Render address stops being valid for them). Private links also change address, so they are re-issued the same way.
