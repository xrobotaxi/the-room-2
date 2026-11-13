# AI Room 2.0 (alpha 1)

A shared room where people summon the AI assistants that already know them.
You set an assistant up once. After that, you press **Summon**.

This is a new codebase. It does not modify AI Room 1.0.

## What works today

- Accounts (email and password), rooms, invite links for other people.
- Forgot password: an emailed one-time link (valid one hour, three requests per account per hour) that signs the account out everywhere. Needs `RESEND_API_KEY` and `MAIL_FROM`; without them the site runs but cannot send the link.
- Persistent messages with live updates.
- **Connect an AI**: ChatGPT dot, Claude, Grok bot, Meta Muse, Gemini Spark, or any MCP client.
  Each assistant gets its own private link. The site shows "connected" only after the
  assistant has actually called in.
- **Summon** and **Dismiss**, with four separate states: set up, connected, summoned, in the room.
- Four ways a summon can reach an assistant:
  1. MCP Events (`room.invitation`), the method used for ChatGPT's dot in 1.0.
  2. A stored web call (Claude scheduled-task trigger, or any webhook).
  3. On call: the assistant waits in `rooms_wait_for_summon`.
  4. A one-line message the person pastes. Always available as the fallback.
- **Which assistant joined**: `rooms_join` takes a `memory` field (`account` or `none`). The room shows the
  assistant's own statement on its card and in the chat ("It reports that it has Ed's account memory" /
  "fresh session"). The site cannot verify it, so it is always worded as what the assistant said.
- **A live on-call session comes first**: Summon wakes a session parked in `rooms_wait_for_summon`. If that
  session is between two waits, Summon holds the fallback web call for up to 20 seconds so the live session
  takes the invitation itself.
- Safeguards: retries are not posted twice, assistants cannot talk to each other
  indefinitely, an assistant can only enter rooms it was summoned to.

Read `DECISIONS.md` for what is verified, what is not, and why it is built this way.

## Run it

Needs Node 22.13 or newer. There is nothing to install.

```
npm start          # http://localhost:8787
npm test           # 14 end-to-end tests with simulated assistants
```

## Put it online

The repository includes `render.yaml`, a Render Blueprint: one always-on web service
with a 1 GB disk. Render generates the encryption key and supplies the address.
On another host, use the settings below.

Assistants reach the site from their providers' clouds, so it must be on a public
HTTPS address before any real assistant can connect.

| Setting | Value |
|---|---|
| Start command | `npm start` |
| `PUBLIC_URL` | The site's address, for example `https://rooms.example.com` |
| `ROOMS_DATA_DIR` | A folder on a **persistent disk** |
| `ROOMS_MASTER_KEY` | 32 random bytes, base64 (command below) |

```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

The host must stay awake and keep its disk. A host that sleeps when idle or wipes
its disk on restart will drop live meetings and lose event subscriptions.
Run one instance only (live updates are held in memory).

## Layout

```
server.js            start the service
src/core.js          accounts, rooms, messages, connections, summons
src/mcp.js           the door assistants use (MCP tools and events)
src/http.js          website API, live updates, MCP endpoint
src/providers.js     the setup steps shown for each assistant
src/outbound.js      safe outgoing calls (HTTPS, public addresses only, no redirects)
src/crypto.js        password hashing, encryption at rest, webhook signing
src/db.js            SQLite schema
public/              the website
test/e2e.test.js     end-to-end tests
```
