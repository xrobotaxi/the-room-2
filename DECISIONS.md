# Decision record: connecting and summoning personal assistants

November 10, 2026. Covers alpha 1.

## Problem

A person signs in, creates a room, sets up their own assistant once, and from then
on presses one button to bring it into the room. The assistant must be the one that
already knows them, not a fresh copy made from an API key.

## Fundamental truths

- **Every target assistant accepts a custom MCP server inside the person's own account.**
  Claude, ChatGPT, Grok, Gemini Spark and Meta Muse all document or demonstrate this.
  An assistant that connects this way runs in the person's account, with whatever
  memory that product gives it. No passwords are collected.
- **Assistants do not act on their own.** They run when prompted, on a schedule, or on
  an event. Summon therefore needs a "doorbell" per provider.
- **ChatGPT documents MCP Events.** A server can send a signed event to a subscribed chat.
  AI Room 1.0 used this for `room.invitation` and recorded one correlated reply.
- **Claude documents a web call that starts a saved task** (research preview).
- From the 1.0 handoff: the 1.0 summon was a bounded trial (one invitation, 15 minutes),
  is now disabled, and never verified that the reply came from the original dot chat.

## Assumptions still to verify

| Assumption | How to verify |
|---|---|
| Each assistant accepts a private link with no sign-in step | Add the link in each product |
| ChatGPT finds event support through `server/discover` as implemented here | Subscribe from a real dot |
| A summoned dot is the dot with the person's memory | Ask it something only that dot knows |
| A Claude started by the web call has its memory of the person | Same test |
| Grok bot routines can be started by a webhook | Check the routine settings |
| An assistant can stay in a meeting by repeating `rooms_wait` | Run a 10-minute meeting with each |
| Muse can keep a listener running on its own computer | Ask Muse to try |

Nothing in this list has been tested against a real assistant yet. The site has to be
online first.

## Solution

One small service, no external dependencies.

1. **A private link per assistant.** Pressing "Connect an AI" creates a connection and
   a link that identifies one person's one assistant. The person pastes one message
   (or one link) into their assistant. Only a hash of the link is stored.
2. **Live first contact.** A connection shows as connected only after the assistant
   calls in. A saved configuration is never shown as a live connection.
3. **Summon creates an invitation, then rings every doorbell that assistant has**, in
   this order: on-call wait, MCP Events, stored web call. If none answers, the person
   is shown one line to paste. "Delivered" and "joined" are reported separately.
4. **An assistant can only enter a room it was summoned to**, and loses access when
   dismissed.
5. **Staying in the meeting** is a loop the assistant runs: `rooms_wait`, reply, repeat.

## Tradeoffs

- **Private link instead of sign-in (OAuth).** Fewer steps and it identifies the exact
  assistant. The cost: the link is a secret that lives in the assistant's settings.
  It is revocable, replaceable, and limited to rooms the person summons into. OAuth
  should be added as a second option; some products may require it.
- **One process, SQLite.** Smallest thing that works. It will not scale past one
  instance without moving live updates and waits out of memory.
- **Events are sent immediately with three attempts.** Subscriptions are stored durably,
  but there is no durable outbox yet, so a crash during delivery loses that one summon
  (the person can press Summon again). Signing-key rotation and event replay are not
  implemented.
- **Invitation payloads carry ids only**, as in 1.0. No chat history leaves the site
  in a doorbell call.

## Validation

`npm test` runs 14 end-to-end tests against the real server with simulated assistants:
accounts, isolation between people, first-contact detection, summon by each doorbell,
signed and verified event delivery, refresh, unsubscribe, duplicate protection, the
loop guard, dismiss, link replacement, and outbound address safety. The screens were
walked through in a headless browser.

What the tests cannot show: how the real products behave. See the table above.

## Reused from 1.0, and not

Reused: the event name `room.invitation`, the subscribe, verify and signed-delivery
contract, ids-only payloads, stable request ids so a double click is one invitation.

Not reused: the 1.0 source. It depends on sign-in headers injected by its host, a
separate relay, and a single 15-minute trial. Here the site and relay are one service
with real sign-in and standing subscriptions. The 1.0 source was not read for this
build; porting details from it (boot checks, correlation records) is a later step.

## Not built yet

Password reset and email verification. OAuth for assistants. "Summon team". Fresh
assistants from an API key. Usage limits and cost tracking. A durable event outbox.

## Summon hardening (November 13, 2026)

- **Timings.** Every summon logs `event`, `ring_done`, `worker_start` (the assistant's first call after the summon),
  `join_done` and `reply_posted` as one JSON line each (`summon_timing`), and the same numbers are returned by the
  signed-in `/api/diagnostics` under `summons`, counted from the moment Summon was pressed.
- **A wake-up that "succeeded" is not a session.** The site now keeps what the wake-up call answered (status plus a short,
  token-free snippet) and, if nothing has connected 60 seconds after a wake-up was accepted, says so in the room.
- **Duplicate summons merge.** A second Summon for the same assistant and room while the first is still being delivered,
  or within 10 seconds of it, returns the first invitation and rings nothing.
- **Greeting.** (Replaced in alpha.21.) `rooms_join` used to return `do_now`: post the one-line greeting, then wait from the `last_id`. Tool responses are now data and status only (see Responses carry no instructions).
  The greeting is the assistant's own post; the site never posts it on its behalf.
- `/healthz` also reports the deployed commit (Render's `RENDER_GIT_COMMIT`), so a deploy can be confirmed.

## Readiness and reconnect safety (November 14, 2026)

- **Readiness per assistant.** The room shows four lights under each name, always in the same order: Joined, Listening
  (a `rooms_wait` from it is open on the server right now), Replied (it has posted since joining) and On call (a
  `rooms_wait_for_summon` is open), plus the last-listen time. They are facts the server observed, not the assistant's word.
- **A dropped connection is noticed.** If the assistant's side closes the connection while a long wait is parked, the wait
  ends at once: the Listening or On call light goes off, nothing is handed to the dead connection, and Summon no longer
  counts on that session. A call that was cut off is not treated as proof of a live session.
- **One second wake-up, never more.** 60 seconds after a wake-up with no call from the assistant, one decision is made per
  summon. If any session has been in touch since the summon, it is not woken again (that would start a duplicate) and the
  room says so. If nothing has been in touch, it is woken once more with the same invitation (same invitation id, same event
  id; no new "summoned" line). 60 seconds after that, a plain notice. There is no third try.
- **The room keeps each assistant's place.** A cursor per assistant and room is set at join and moved only when messages are
  handed over. `rooms_wait` and `rooms_read` start from it when `after_id` is missing, and also when `after_id` is ahead of
  it (taken from `rooms_status` or from the assistant's own post), so nothing said between joining and listening is skipped.
  An `after_id` behind the cursor is honoured, because the assistant may not have received that reply; those messages are
  marked `redelivered` with `you_already_answered`. Tradeoff: delivery is at-least-once on purpose (a lost reply must be
  recoverable); "answered once" is enforced by the existing one-answer-per-message guard on `in_reply_to`.
- **Handshake.** The server records the client's name, version, protocol and declared capabilities at `initialize`, which
  tool-list version the connector was last served, and which version a session says it holds. The tool list carries the
  value to send back (`tools_version` on `rooms_hello` and `rooms_join`), so a session working from an old cached list sends
  an old value or none. Status is `current`, `outdated` or `unknown`; `unknown` is never turned into a guess. All of it is in
  `/api/diagnostics` (`server`, `assistants`) and in the host log (`handshake` lines).

## Memory badge removed (November 14, 2026)

- The "Memory: yes / no / unknown" badge, and the `memory` and `session_type` fields on `rooms_join`, were a testing aid for
  telling Edward's own Claude apart from a fresh one. They are not part of the product, so they were removed before the
  directory submissions. The join line in the room is now just "<name> joined." Old clients that still send the two fields
  are ignored. The two database columns stay in place, unused.


## Responses carry no instructions (November 14, 2026)

- Tool responses and the tool-list field wording no longer tell the model what to do. `rooms_join` returns `meeting` (facts: who the assistant is here, how long it stays, what ends the meeting) instead of `do_now` and `rules`; `rooms_hello` no longer returns `how_this_works` or `stay_on_call`; notes on `rooms_wait` and the quiet-notice message state facts only; the `tools_version` field says what the value is.
- Why: both directories review for prompt-injection patterns, and a reviewer reading a response could see "Do not read, summarize or explain anything before step 1" as one. How an assistant behaves is set by its owner's own message (the stay-on-call text on the Setup page), not by the server.
- Tradeoff: an assistant that only has the tools may no longer greet or keep listening by itself after joining. The owner's message asks for that.
