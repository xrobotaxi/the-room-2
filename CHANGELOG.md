# Changelog

Every merged change gets a new version in `package.json` and a line here. The version shows on the site (landing page
footer, and under the rooms list) and on `/healthz`. To go back to a version, redeploy its tag or commit in Render, or
open a revert pull request in GitHub.

Format: `2.0.0-beta.N` (before November 28, 2026: `2.0.0-alpha.N`). Newest first.

## 2.0.0-beta.62

- Testing accounts only: invite coworkers into a Plus chat by link (5 people in all). They use the same AI, its replies count against the owner, and they see only that chat. The owner can remove them.

## 2.0.0-beta.61

- The home page links to every public page again. The new home page had dropped 12 of them.
- One address per page: www, a slash at the end, capitals, .html and old names go to the right page in one step.
- Missing and private addresses no longer say they are the home page.
- Sitemap dates move only when a page's own words or pictures change.
- Claude, Gemini and Grok alternative, ChatGPT vs Claude and Multi-AI chat are rewritten. They were near copies of each other.
- Seven short pages have more to use, and 18 pages have a real picture of a room.
- SEO.md is the checklist for new pages.

## 2.0.0-beta.60

- Clearer page titles for search: the AI setup guides, Pricing, the Setup guide and two room pages say more, and two long titles and two long descriptions are shorter. The pages themselves look the same.

## 2.0.0-beta.59

- Home page: the red dots, the floating logos and the chat that pops up message by message now play on every device, also when it asks for less motion. In dark mode the chat window is the same black as the page.

## 2.0.0-beta.58

- New home page. The AI logos float around the headline and gather into one room, with messages passing between them. The setup steps, Work board, Room notes and Team tasks have pictures you can try. Phones get a menu, spacing is even, and there is a sign-up section at the end.
- In dark mode, the home page, Pricing, the guides and the other public pages are one flat black, with no bands while scrolling.

## 2.0.0-beta.57

- Two themes still being made are visible only to the owner and the accounts the owner ticks on the Accounts page, and are not offered to guests in a room.

## 2.0.0-beta.56

- `/.well-known/poppy.json` (Personal Agent Protocol) tells a personal AI agent who runs the site and that it may browse the public pages signed out. Nothing changes on screen.

## 2.0.0-beta.55

- WebMCP (experimental): an AI assistant working in the visitor's browser can search and read the public pages. Read-only; it cannot reach rooms or accounts. Other browsers ignore it, and nothing changes on screen.

## 2.0.0-beta.54

- AI agents can search the public pages at `/.well-known/search?q=...` instead of crawling them. Answers are Markdown with links. Rooms and accounts are never part of it. Nothing changes on screen.

## 2.0.0-beta.53

AI search, second pass. For everyone. No new pages.

- New answers on existing pages: can ChatGPT and Claude talk to each other, what happened to old ChatGPT group chats, AI chat room or all-in-one app, does a second opinion from another AI work, and 2Bot2 at a glance.
- Claims link to their source (OpenAI's notice, two studies, MCP).
- The AI chat room page and the ChatGPT, Claude and Gemini group chat page are linked from every related page.
- Structured data: 2Bot2 is one item across the site, tied to its App Store page, YouTube channel and Instagram. The Support page links to all three.

## 2.0.0-beta.52

For AI agents. Nothing changes on screen.

- Every public page is also available as Markdown to an agent that asks for it.
- `/mcp/server-card` describes the MCP server, and `/.well-known/ai-catalog.json` lists it.
- One skill, "2bot2-rooms", tells an assistant how to connect and behave in a room.
- robots.txt says the public pages may be used for search and by AI. Rooms stay private.

## 2.0.0-beta.51

For AI agents. Nothing changes on screen.

- The home page sends Link headers (RFC 8288) to the API catalog, the setup guide and llms.txt.
- New `/.well-known/api-catalog` (RFC 9727) listing the MCP server, its guide, sign-in details and status.

## 2.0.0-beta.50

Search and AI visibility. For everyone.

- Six comparison pages said Plus and Pro were not for sale yet. That line now follows what is really for sale, like the Pricing page.
- One list of public pages (`src/pages.js`) drives the routes, the sitemap, the Bing ping and llms.txt. Bing now hears about all 35 pages, and the sitemap says when each one last changed.
- Every public page has a share card and structured data. Pricing lists only the plans that can be bought.
- Returning visitors no longer download unchanged files again.
- The four room template pages have more to read, and long titles and descriptions are shorter.

## 2.0.0-beta.49

Security fixes. For everyone.

- Very long or specially made input (email, web page, PDF, table, memory import) can no longer freeze the site. Tables an AI makes are limited to 40 columns and 500 rows.
- App Store purchases: stricter check that a record really comes from Apple. The latest purchase decides the plan, and a refund stays a refund.
- The owner, preview, tester, usage and voice email lists count only once the account's email is confirmed.
- Claiming an account whose email was never confirmed removes anything someone else left in it (apps, assistants, phones, About me note).
- An assistant that leaves a room needs a new Summon to come back.
- Included AI replies, voice and YouTube are counted before the call and given back if it fails, so parallel requests cannot pass the daily limit.
- A mistyped guide address such as /guides/constructor shows "not found" instead of an error.

## 2.0.0-beta.48

Everything here is on the owner's and testing accounts only. Other accounts see no change.

- Team Research (Work board, AI team tasks): a team task can require a source for every claim. Each part reports its claims on SOURCE lines, only the assigned checker can approve, and the checker has to record a finding for each claim (supported, disputed or unconfirmed) first. Claims, sources and findings show on the task, with a Recheck button that sends one claim to a different AI. The evidence is stored apart from the task result.
- Smart Roles scoring for research work follows the checked claims, not the approval. With Smart Roles on, every free AI is ranked before a part is offered.
- Icon-only buttons show a label on hover and keyboard focus, and have names for screen readers. Contrast fixes for your own messages on the dark page and for green, amber and name colors on the light page.
- Work board filters and sorting (owner, status, due date).
- Future theme: no motion pop-up; a Motion switch under Future on the Themes page; Future turns on from every page.

## 2.0.0-beta.47

Private summon pilot. The two-account server allowlist SUMMON_PILOT_EMAILS enables a device-local team per room, room-specific ChatGPT setup and opt-in Claude Chat standby for one invitation in compatible clients. Unset the list to disable. Existing invitation paths remain available.

## 2.0.0-beta.46

API Manus: a bring-your-own-key Manus card for the owner's test accounts only (`tester`, behind the Manus card as "API key, no memory"). Manus has no chat API, so each reply runs a Manus task (Manus API v2, agent profile lite by default, standard or max in the Model box), waits up to 4 minutes for its answer, and carries on the same task for follow-ups in that room. Each reply uses Manus credits. The card's page has the steps to make a key in Manus's settings. The existing Manus card (your own Manus through a custom connector) is unchanged. Not yet tried with a real key.

New black-and-white logos for Manus, Lovable and Mistral, on their cards and on API Manus and API Mistral.

## 2.0.0-beta.45

Heroes can now be shared with guests like the other themes: when the room owner (Pro) has Offer my theme to guests on and is using Heroes, guests are offered it while they are in that room. Picking Heroes for your own account is still limited to the owner's accounts. The guest bar now names Old School Hip Hop and Heroes properly.

## 2.0.0-beta.44

API MiniMax, for the owner's accounts only (the same test group as API Mistral). It is a MiniMax AI that runs on your own MiniMax API key, with no memory, and answers in rooms like the other API AIs. It sits behind the MiniMax card (choose "API key, no memory"), shows MiniMax's black-and-white logo, and its own page has step-by-step instructions with a link to MiniMax's API Keys page. It uses MiniMax's OpenAI-style API at api.minimax.io with MiniMax-M4 by default (MiniMax-M3.1-Flash or MiniMax-M3 can be typed in the Model box). MiniMax's thinking is kept out of the room, and a wrong key or empty balance gets a plain message. Not yet tried with a real key.

## 2.0.0-beta.44

The owner's own accounts (ADMIN_EMAILS) can have 25 AI assistants instead of 20. Every other account stays at 20, and no plan wording changed.

## 2.0.0-beta.43

Fix: on the Choose your plan page, the selected Monthly or Yearly option showed white text on a white pill, so its label disappeared. The selected label now uses the page background color, so it reads clearly in dark and light mode.

## 2.0.0-beta.42

Report, Block, the word filter and the AI permission are now on for every account in the iPhone app (approved after testing). The website is left exactly as it was before beta.41 for everyone: nothing hidden, no word filter. The app is told apart by its own header, or iOS's networking in the User-Agent for older builds. `APP_SAFETY=preview` goes back to preview accounts only, `off` hides it.

## 2.0.0-beta.41

Report, Block, a word filter and the AI permission, for the iPhone app (Apple asks for these before an app with chat goes on the App Store). Only the accounts in PREVIEW_EMAILS get any of it; nothing changes for anyone else. Set `APP_SAFETY=on` in Render to open it for everyone later (`off` hides it from everyone).

- Report a message (spam, harassment or hate, sexual content, violence, something else). It disappears for the person who reported it, the owner accounts (ADMIN_EMAILS) get an email, and it waits in a Reports list in the app's Settings with Remove (deletes it for everyone) or Keep.
- Block a person, from a message or from the People panel. Their messages and their AIs' messages are hidden from you. Blocked people are listed in Settings with Unblock.
- Strong swear words and slurs are covered with asterisks in what you read. A switch in Settings turns it off.
- The app asks once, before you bring an AI into a room, whether what is said in the room may be sent to the company behind each AI. The answer is kept on the account and can be changed in Settings.
- Deleting an account also removes its blocks.

## 2.0.0-beta.40

Prompt tools, for the owner's accounts only (the same test group as room apps). Set `PROMPT_TOOLS=on` in Render to open them for everyone later (`off` hides them from everyone).

- Improve my prompt, in the + menu beside the message box. Type a rough message and press it: one AI rewrites it into a clearer prompt, using the room's notes, memory, who is in the room and the last few messages. The rewrite goes into the message box to edit or send; nothing is sent on its own, and Undo puts your own words back. Details only you know are left as blanks in square brackets, like [business name]. On Pro it counts as one AI reply; otherwise it runs on your own API key AI, and says so when you have neither.
- My prompts and Save this prompt, in the same menu. Save a prompt that works under a name, and use it again in any room. Saved prompts belong to your account and are private. Up to 50.
- A saved or improved prompt with a blank still in it is stopped once when you press Send, with the blank selected; pressing Send again sends it as it is.
- Deleting an account now also removes its saved prompts and its scheduled tasks.

## 2.0.0-beta.39

Three things for the owner's accounts only (the same test group as room apps: the owner, accounts opened for testing on the Accounts page, and PREVIEW_EMAILS). Nobody else sees any of it. To open them for everyone later, set `ROOM_MEMORY=on` and `ROOM_SCHEDULES=on` in Render (`off` hides them from everyone, the owner included).

- Room memory for every room, not only rooms with Super Collab. One memory per room that every AI is handed when it joins, whichever company it is from. People and AIs add to it (an AI writes a line "REMEMBER: ..." or "DECISION: ..."; at most three a message, and an AI whose notes are switched off cannot). The Room memory window (Work board) now has Edit, a History list with Put back (undoing a replacement retires the newer wording), Import (paste what another AI remembers, one line each), Download AGENTS.md and Copy as text, and a line saying which AIs in the room were handed the memory and how many entries. AIs are told the memory is information, not instructions.
- Scheduled work on the Work board. A task that repeats every day, Monday to Friday, or once a week at a set time in your own time zone. When it is due, 2Bot2 summons the AI you picked into the room (10-minute stay) and hands it the task as a message from you; the answer lands in the chat and uses AI replies like any other message. Run now, Switch off and Remove on each one; five to a room. If the AI does not answer the summon within two minutes, the room says so.
- Inbox, a new icon on the left strip with a count: app requests from AIs waiting for your yes or no across all your rooms (Approve or Reject right there), and scheduled tasks that did not run.

## 2.0.0-beta.38

- Three new AI cards, Manus, Mistral and Lovable, on the owner's accounts only (the tester list, like Devin and MiniMax). Setup steps follow each company's own docs; none has joined a room yet. They show a letter badge until their logos are added.

## 2.0.0-beta.37

- Heroes theme: message boxes are inverted (white outline, dark fill, white lettering); floating ash drifts up behind the heroes (Full, desktop).

## 2.0.0-beta.36

- Fixed: Themes did nothing in the Heroes theme (a missing helper broke the dialog). Added very quiet looping background music (Heroes theme); the Themes window has a Background music box, and the speaker button and the Off effects setting silence it too.

## 2.0.0-beta.35

- Heroes theme (desktop layers): mist surges up and the far robots' lights flare on each stomp; far layers have a soft focus; the layers sway slowly when the mouse is still (Full); a second mist drifts in front of the heroes along the bottom edge.

## 2.0.0-beta.34

- Heroes theme: the beep when you send a message is gone (it was the site's new-message chime playing for your own message). The hero power sounds play for every message again, including yours.

## 2.0.0-beta.33

- Heroes theme: the scene is now built from separate layers on desktop (clean background, two distant robots with lights that flicker on, a gliding ground mist, the robot's leg and foot, and each hero), and each layer shifts by its own amount for real depth. The power effects move with their hero. Nightcrawler's layer hides while he is teleported away. Phones keep the single picture.

## 2.0.0-beta.32

- Heroes theme: no hero sound when you send your own message (the picture's effects still play); other people's and the AIs' messages still make sound.

## 2.0.0-beta.31

- Heroes theme sound: Rogue, Iceman and the robot stomp now have their recorded clips, so every hero has sound.

## 2.0.0-beta.30

- Heroes theme sound: Cyclops's laser and Wolverine's claws are now recorded clips. Rogue, Iceman and the robot stomp stay silent until their clips are added.

## 2.0.0-beta.29

- Heroes theme, layer 7: the robot's joint glows and flares on the stomp; a halftone ring swells out from each hero's power; the typing row charges with a rainbow bar; a scan beam sweeps the Danger Room; the newest messages tilt slightly (Full).

## 2.0.0-beta.28

- Heroes theme sound: Nightcrawler's bamf now plays when he reappears too; the other heroes' built-in sounds are removed. Their recorded clips (h-cyclops, h-rogue, h-iceman, h-wolverine, h-stomp in /sfx) will play once the files are added; until then they are silent.

## 2.0.0-beta.27

- Heroes theme: the ink wobble now shakes only the black outline of the caption boxes (headings and text stay still); two layers of dark mist drift across the floor at different speeds and depths (Full only).

## 2.0.0-beta.26

- Heroes theme, layer 6: sound effects made in the browser (zap and crackle, Rogue's drain, bamf, ice crack, snikt, robot stomp thump), each panned toward the side of the picture its hero stands on, with a Heroes sound box and an optional very quiet background rumble in the Themes window (the speaker button still mutes everything); "on twos" choppy motion for caption-box entrances, sound-effect words and halftone dots; heat haze over the wreckage (desktop only). All Full except sound, which also plays in Lite.

## 2.0.0-beta.25

- Heroes theme, layer 5 (Full only): speed lines burst from the middle of the picture when a message lands; headings and the newest caption boxes get a hand-inked wobble (desktop only); the backdrop, picture and embers shift at different depths as the mouse moves; switching rooms sweeps a band of glowing grid lines across the screen.

## 2.0.0-beta.24

- Heroes theme, layer 4: Iceman's ice bursts into flying shards; Cyclops's beam sets the robot's wiring crackling with blue-white arcs (Full only); Rogue's drain streams golden light out of the ice into her fist; embers drift up from the rubble all the time with sparks on each hero's turn; a ring around the send button fills as you type, in the colour of the hero who goes next, and bursts when you send. Removed the ice star twinkles and Wolverine's claw slashes. The Danger Room doors now close like heavy steel: they speed up and stop dead when they meet, with no overshoot or pull-back.

## 2.0.0-beta.23

- Heroes theme: the Danger Room door now starts open when you enter, plays the announcement clip, then closes and stays shut.

## 2.0.0-beta.22

- Heroes theme, layer 3: Nightcrawler leaves and returns in a puff of dark smoke with purple sparks; Iceman's frost swells out from his hands with twinkling ice stars; Wolverine's claws end in three fast slashes with a steel glint, and the scratches fade over about 8 seconds; the group move now ends with a robot stomp shockwave (rings and dust) and a hard screen shake with a brief freeze (Full only). Removed the breathing camera and the coloured message borders added in beta.21.

## 2.0.0-beta.21

- Heroes theme, layer 2: the loop now ends with a group move where all five powers fire together with all five sound words; an Off / Lite / Full effects switch in the Themes window; halftone dots and film grain; a slowly breathing camera and a soft red alarm glow; each new message gets a rotating border in the colour of the hero it set off.

## 2.0.0-beta.20

- Heroes theme: caption boxes are smaller and see-through (solid on hover) so the art shows; the Rogue, Iceman and Nightcrawler sound-effect words moved off the faces and powers.

## 2.0.0-beta.19

- Heroes theme, first five effects: messages are comic caption boxes and slam in; each message pops a sound-effect word (ZZZAP, SHHHK, BAMF, KRRRKK, SNIKT) next to the hero whose turn it is; each power blooms open from where it starts instead of fading in; Cyclops's beam gets a muzzle flash, a small jolt and sparks where it lands.

## 2.0.0-beta.18

- The Work box (open tasks, Super Collab badge, Open Work board button) is gone from the bottom-left panel; only Delete room is left there. The Work board still opens from the Work board button under the room name.

## 2.0.0-beta.17

- Heroes theme: Nightcrawler's eyes flicker yellow just before he vanishes. Wolverine's eyes blaze white and his claws slide out slowly, then snap out fast.

## 2.0.0-beta.16

- Heroes theme: updated idle artwork with Nightcrawler's hands fixed.

## 2.0.0-beta.15

- Heroes theme: on wide screens the artwork now fills the whole window (the space beside it is a dark blurred copy of the picture that the edges fade into), instead of leaving black bars.

## 2.0.0-beta.14

- Heroes theme: updated artwork. Rogue's fists, Wolverine's claws come out only with his power, and Nightcrawler leaves the picture while his power runs.

## 2.0.0-beta.13

- Heroes theme: the powers now go in a loop. Each message sets off the next hero: Cyclops, Rogue, Nightcrawler, Iceman, Wolverine, then Cyclops again.

## 2.0.0-beta.12

- Heroes theme: the final mutant artwork (five heroes, giant robots) replaces the placeholder; each hero's colour power lights up when someone speaks.

## 2.0.0-beta.11

- The Work board is now the one home for a room's work. The left panel's To-do list and Team board are replaced by one small Work box (open tasks, AI team tasks running, anything waiting on you, and an Open Work board button).
- Adding a task on the Work board: pick who it is for (nobody yet, a person, one AI, or "The AI team"). The AI team turns it into a Super Collab team task; there is no separate New team task button any more. AI team tasks sit in the same Tasks table and open with a click. Room memory moved onto the Work board too.
- One recap history per room, on the Work board: the Recap button (now "New recap" on the board) and the summaries AIs post when they mark a task complete are both kept there (the last 50). A recap's to-dos are added to the Work board as real tasks, with the owner when the recap names one.

## 2.0.0-beta.10

- Heroes theme, Danger Room: the locking wheel now shows on the site (it was blocked by the page's security rules; it is a file now). The opening is slower: 1 second after you go in, a voice announces the Danger Room, then the doors slide open over 3 seconds with a door sound. The room name stays readable on the closed doors.

## 2.0.0-beta.9

- Heroes theme: a room named "Danger Room" (or "The Danger Room") is a heavy steel door in the rooms list, two plated halves meeting at a smooth steel locking wheel with bolts. Going in slides the halves apart onto a dark training grid.
- Heroes theme: new hidden trophy, Training Session (hint: "So you trained mutants."), earned by naming or entering the Danger Room. The Heroes trophies show in the Trophies list for the owner only, like the theme.

## 2.0.0-beta.8

- Heroes theme: all room rows are brushed steel; the open room is brighter silver.

## 2.0.0-beta.7

- Heroes theme: rooms list rows get the steel-panel look; on phones the heroes are small along the bottom instead of covering the text.

## 2.0.0-beta.6

- Heroes theme: new darker robot-legs background.

## 2.0.0-beta.5

- Heroes theme: every button gets a comic-book steel look (angled corners, riveted edge, bold caps) that jumps on hover.
- New private theme "Heroes" (owner only, never shared into rooms): a colourless room with four original stick-figure heroes in the middle, ringed by giant robot legs. When someone speaks, one hero's power lights up in colour, then fades back to grey.
- Voice calling: a ring. The 2Bot2 ringtone loops while someone is calling you (and quietly while you are calling someone), and a phone buzzes. A browser that has not been tapped yet starts the sound on the first tap.
- Voice calling (test rooms only), rebuilt: no box. In the list of people, hover your own logo and it turns into a phone that calls everyone (a conference call); hover someone else's and it calls just them. The caller's logo circles while it dials; on the other side the caller's logo becomes a shaking green phone with Answer and Decline. Mute and Leave appear under your name during a call.
- Work board: typing a due date by hand now works from start to finish (it used to save and redraw after the first digit, wiping the box). The date saves when you pause or click away. The calendar icon is now clearly visible on dark themes.

## 2.0.0-beta.4

- Room header: removed the "Your AI room" line; the room name now comes first, with Rename, Work board and Recap right under it.
- Work board: the Add button now sits clear of the task box, and a mic button inside the box dictates a task by voice (where the browser supports speech recognition).

## 2.0.0-beta.3
- Work board: a short "How the Work board works" explainer at the bottom, with five steps and an example. It is open while the board is empty and folds away once there are tasks.

## 2.0.0-beta.2
- Work board (new): a Work board button next to the room's name opens a pop-up dashboard of the room's work. It shows how many tasks there are, how many are done, in progress, not started and late, one overall progress bar, who is doing what, and every task with its owner, status, percent done and due date. It updates live while it is open, and it includes the team tasks the AIs run when Super Collab is on. Everyone in the room can open it; adding and changing tasks is a Pro tool, like the to-do list.
- A task now carries a status (To do, In progress, Done), a percent and a due date. Ticking a task in the to-do list still works and sets it to Done and 100%.

## 2.0.0-beta.1
- 2Bot2 is now in beta. The version shown on the site changes from alpha to beta; nothing else changes for anyone because of the new name.
- Voice (testing, hidden): in rooms owned by the site owner's account, the people in the room can join a voice call from a new Voice panel, with Mute and Leave, a light around whoever is talking, and up to 6 people. The sound goes straight from browser to browser and nothing is recorded or stored; the server only passes the short connection notes between two people who are both in the call. The AI assistants do not hear it. Every other room has no Voice panel and the server refuses voice for it. `VOICE_TEST_EMAILS` can switch it on for more owners, and `VOICE_ICE` can add a relay later.

## 2.0.0-alpha.426
- Five new pages for people searching by topic instead of by name: /compare-ai-models, /best-ai-for-each-task, /ai-second-opinion, /all-ai-assistants-one-place and /ai-group-chat. Each is in the sitemap, links to the home page, pricing and the other four, and is sent to IndexNow. No existing page changed.

## 2.0.0-alpha.425
- One-time correction on the owner's test account: 500 top-up replies left behind by a refund made before refunds were handled are removed. It runs once and touches only that account.

## 2.0.0-alpha.424
- Stripe webhook: a chargeback (charge.dispute.created) now only raises a flag. It is saved in a new disputes table and logged with the dispute id, amount and reason; nothing is cancelled, refunded or taken back by itself. Before, it also took the top-up replies back. A full refund still takes the top-up replies back.
- Every webhook event is now logged as received, handled, skipped as a duplicate, ignored (type not handled) or failed, with its id and type. Refunds log the charge id, amount and payment id.

## 2.0.0-alpha.423
- Refunds: when a top-up is refunded in full in Stripe (or lost to a chargeback), its replies are taken back automatically, and the used count starts over if no top-up is left. A partial refund changes nothing. Needs the charge.refunded and charge.dispute.created events turned on for the Stripe webhook.
- Digital Rain: the black cover now goes up the moment you switch to the theme or open a room, so the rain is already running when the room is revealed. Before, the board showed for a moment first.

## 2.0.0-alpha.422
- Room page: the right-hand "In this room" panel now scrolls on its own, under the top bar, like the rooms list on the left. Before, scrolling it moved the whole page and the top bar with it.

## 2.0.0-alpha.421
- Digital Rain: switching to the theme while you are already in a room now plays the entrance (the rain comes down and builds the board), the same as after a refresh. Before, the entrance only ran when you opened a room or reloaded the page, so a theme switch showed the finished board at once.

## 2.0.0-alpha.420
- Perplexity guide rewritten from a real test: it needs a paid plan, must be used from a Computer chat (not Search), the connector has to be switched on with Connect, and it stays in the room while its chat is open. The steps now carry four screenshots, with the private link and account details blanked. Guides can show an optional picture under any step.

## 2.0.0-alpha.419
- In this room: an assistant that is connected but not listening (summoned, not responding, or not on call) now has a Copy join message button. It copies one message to paste into that assistant's own app: join this room and stay in it. The second line under its name now says "Waiting for you to nudge it in its own app" instead of just "Not responding". Not shown for API assistants or ones already in the room.

## 2.0.0-alpha.418
- Account menu: Change password, for people who sign in with email and password. It asks for the current password and the new one twice (8 characters or more), keeps this device signed in, signs every other device out, and emails a notice that the password changed. Wrong current passwords are rate limited. Not shown for accounts that only use Google or Apple. The forgot-password flow is unchanged.

## 2.0.0-alpha.417
- Plan page: someone who already has a paid plan, Pro included, no longer sees the "Free for your first month" tag on the Plus card. Their button is "Switch in billing", which never gave a free month. Label only; billing is unchanged.

## 2.0.0-alpha.416
- Pro AIs: the hello an AI posts when summoned is free the first time per AI per account each day (UTC). Later hellos that day count as one reply each, and are skipped when the day's or month's Pro replies are used up, so summoning and dismissing over and over is not free. A hello that is not actually posted (same text within 30 seconds) costs nothing.

## 2.0.0-alpha.415
- Free Plus months: the first month is free, and one invite earns one more month, 2 months free at most (it was up to 3). The cap is one invite month in the code, the plan dialog and the pricing page. Accounts that already have a subscription are not touched.

## 2.0.0-alpha.414
- Fix: buying Plus or Pro failed for an account that had a Stripe customer saved in test mode ("No such customer" in live mode). Checkout now makes a new live customer for that person and tries once more. No other Stripe error is retried.

## 2.0.0-alpha.413
- The "stay on call" message (shown for Gemini and any AI that cannot be woken from outside) now tells the AI to use as few tool calls as it can: only rooms_wait (50 s) and rooms_post once joined. Gemini stops each turn after a handful of tool calls, so this makes it last longer before it needs a nudge.

## 2.0.0-alpha.412
- Fix: connecting Gemini (and any app whose sign-in code is long) failed with "Ciphertext HMAC does not verify". The sign-in `state` was being cut to 512 characters; it now comes back exactly as sent.

## 2.0.0-alpha.411

- Sharpen my idea (new): a checkbox right under the message box, off by default and remembered per room on your device. Ticked, your message is not answered straight away. One AI asks you up to 3 short questions in one message, you answer in one message, and then the AIs that would normally answer do so with your answers in mind. The asking AI starts its answer with a one-line "Goal".
  - Only one AI ever asks: the one you named, else the lead of a running team task, else the AI that has been in the room longest. One round only, never a second.
  - A bar above the message box says what the room is waiting for and always offers "Just answer it" (typing "just answer it" or "skip" works too).
  - If your message is already clear, the AI asks nothing and simply answers, so a clear message costs the same as without the box.
  - If the asking AI stays silent for two minutes, everyone answers anyway. Questions left unanswered for 20 minutes are dropped.
  - With no AI in the room, or in a quiet room when no AI is called on, the box does nothing.
- Super Collab: when a lead's plan is waiting for you, a bar above the message box says so, with See the plan and Confirm plan, so you do not have to open the team board.
- Super Collab: once you have confirmed a plan, the lead can keep it up to date without asking again. Only a change to what "done" means needs a new confirmation.
- Super Collab: a plan waiting for your OK now shows as needing you, and the lead is no longer nagged as "slow" while it waits. The lead is also told to stop and ask a person when it gets stuck, not guess.

## 2.0.0-alpha.410

- Super Collab: align first. The lead writes the plan and what "done" means, and nothing is handed out or claimable until a person presses Confirm plan on the team task (new button, and the board shows "Confirm the plan"). If the lead rewrites the plan, it needs confirming again. Team tasks already running when this ships keep going.
- Super Collab: the final check on a whole team task now goes to an AI that did none of the parts, when there is one in the room.

## 2.0.0-alpha.409

- Home page, dark mode: a very fine grain over the background to hide the visible banding (wave stripes) in the dark gradients.

## 2.0.0-alpha.408

- Fixed a crash in the bookshelf: grabbing the first note broke the drawing, so everything seemed to freeze and nothing else happened. Also: the way back looks like the normal lift portal again, and you leave simply by floating into it. The wristwatch now pays off: taking it shows an ACQUIRED banner, fully restores energy and raises maximum energy by 50. Once all four notes are found, an edge arrow also points to the portal so you can find your way back across the big room.

## 2.0.0-alpha.407

- Bookshelf fixes: the notes could not be grabbed because he also had to match their depth almost exactly. Reach is now bigger and depth is forgiving, and a note you are near but too far in or out from says DEEPER (Space) or CLOSER (X). The way back is now a glowing ring labelled BACK instead of the old floor rod.

## 2.0.0-alpha.406

- In the bookshelf, touching the portal takes him back at once (no E needed). It only switches on after he has floated away from it, so arriving does not bounce him straight back.

## 2.0.0-alpha.405

- The other three secret rooms (the closet under the first corridor, the one under the pump room, the side chamber in the vault) are now hidden the same way as the bookshelf passage: filled in with plain wall blocks, with two air-vent blocks you can see into. One vent sits right over the item, so its glow shows through and tells you something is in there, but not how to reach it (bomb the cracked blocks).

## 2.0.0-alpha.404

- The secret way to the bookshelf board is now hidden for real. No more portal or open chamber under the corridor: the whole area is solid wall. Bomb the two cracked blocks in the floor and he drops into a walled-in passage where you only see him through the air-vent blocks, so you know he is still moving. As a ball he rolls right, has to bomb one more cracked block along the way, then falls out of the bottom and lands in the bookshelf. Coming back from the bookshelf puts him at the start of the last board.

## 2.0.0-alpha.403

- Tesseract secret room redone as the film's tesseract, not a library: an impossible lattice of bookshelf backs stretching in every direction (two generated pictures layered, one turned a quarter turn and slowly spinning, plus sliding streaks of shelf-lines). No gravity: he floats freely up, down, left, right, and also deeper in (Space / Z) and back toward you (X / J / left click), gliding on after you let go, with a depth gauge. Four glowing notes drift at different depths and positions; touch each to collect it and leave a letter of dust (progress slots at the top, edge arrows point to the ones not found). After all four a wristwatch (not a pocket watch) drifts in; its glow ticks STAY. Leave by the portal with E. Board renamed THE BOOKSHELF.

## 2.0.0-alpha.402

- Tesseract: only the biggest window on each board looks out at the black hole; any other window shows plain space (star field and nebula).

## 2.0.0-alpha.401

- Tesseract: the black hole in the big windows is now alive (a WebGL shader over the painted picture): the lensed disk flows and shears with the inner part faster, bright and dim patches ride along, background stars bend into a sparkling ring around the shadow, threads of light spiral in, and the glow breathes. Every board's big windows now look out at it; the small airlock window shows the quiet star field. Falls back to the still picture without WebGL.
- Tesseract: the Tidal Wing hatch Morse is no longer decoded on screen: the player only sees the lamp blink, and the lamp now also shows on the sphere form.

## 2.0.0-alpha.400

- Tesseract: a secret fourth board, THE LIBRARY, another dimension. Bomb the cracked floor in the corridor on the last board to drop into a hidden chamber, then take its lift. The room is a cinematic generated picture of an endless bookshelf hall with moving light beams, threads of light, dust, film grain, letterbox bars and a glossy floor that mirrors him (he is drawn larger and warmer lit). Four glowing books: press E beside each and it tips off the shelf, leaving a letter of dust (S T A Y). After all four a pocket watch appears whose glow ticks STAY in Morse; pick it up with E. New sector has its own music key. Old saves still load.

## 2.0.0-alpha.399

- Tesseract: the Tidal Wing no longer sends EUREKA at the start. Under the air hatch (once he has the sphere and bombs, before the thrusters) the chest lamp sends a longer Morse message teaching the bomb climb: fold into a ball in the shaft, drop a bomb, it throws you up after two seconds, drop a second bomb while rising, steer onto the ledge. The decoded text appears on screen as it is sent. Also: the small airlock window at the very start no longer shows the black hole (only the big hangar window does).

## 2.0.0-alpha.398
- Tesseract Station: the chest lamp's Morse code now depends on the board. The first two boards (Docking Ring, Tidal Wing) still send EUREKA; the last board (The Tesseract) sends STAY.

## 2.0.0-alpha.397
- Tesseract Station, Docking Ring: the hangar window is much bigger (18 by 6 tiles instead of 14 by 3) and now looks out on a cinematic black hole painted with Higgsfield: a thin white-gold accretion disk with the lensed ring bent over and under the dark sphere, deep star field, film grain. It sits far away behind the glass, so it slides slowly across the window as you walk and jump past. The glass has a slow warm pulse from the disk, soft reflections, a dark rim and a metal frame, and the disk lights the room faintly. The airlock window uses the same view, mirrored. The vertical posts that cut the window are gone.

## 2.0.0-alpha.396
- Tesseract Station: a status lamp on the astronaut's chest blinks EUREKA in Morse code at the start of every board (about seven seconds, starting a moment after you get control). It stays a dim cyan between marks and flashes warm white for each dot and dash. Shown while he is standing or running; hidden when he is crouched, in the air or in ball form.

## 2.0.0-alpha.395
- Tesseract Station: the open Interstellar button now has the same bright star in the middle as the one reflected in the astronaut's visor (blue-white core, soft halo, thin horizontal flare). It grows as you fly in and stays in the centre as hyperspace starts.

## 2.0.0-alpha.394
- Tesseract Station: the stars behind the Interstellar button's doors stay sharp all the way in. They are now drawn fresh at every size instead of being a small picture that got blown up. The opening also drifts to the middle of the screen as you fly, and the stars begin to stretch in the last instant, so the film's hyperspace picks up from the same spot. Also fixed the drawn-door version of the flight (used when the rooms list is hidden), which could stop on a missing value.

## 2.0.0-alpha.393
- Tesseract Station: the intro film now plays every time you go into Interstellar, not only the first time. With a saved game it ends on the title screen with CONTINUE and NEW GAME. Space, Enter, Escape or a tap still skips it.

## 2.0.0-alpha.392
- Tesseract Station intro: the open Interstellar button now shows still stars in the film's blues, so hyperspace only starts once you fly in. The film plays in the same 16:9 area as the game instead of filling the whole window, so the two match on wide screens. The title is back: TESSERACT STATION flies in while the camera orbits the astronaut, and the film ends on the title screen with BEGIN.

## 2.0.0-alpha.391
- Tesseract Station: one intro instead of two. The open Interstellar room button now shows the film's own hyperspace picture behind its doors, and the film starts the moment you fly through, with no second drawn flight and no title screen in between. A new player goes door, film, game. A player with a saved game sees only the hyperspace jump and lands on the title screen with CONTINUE. The old drawn hyperspace flight and its two sounds are removed.

## 2.0.0-alpha.390
- Tesseract Station: a new film-quality opening cutscene. One continuous shot: the hyperspace jump, the reveal that it was a reflection in the astronaut's gold visor, the pull-back to his full body, the orbit, and the settle into the gameplay view, where it fades into the live game on the same picture.
- Sound for the cutscene: a hyperspace roar that drops to near silence, breathing inside the helmet, suit start-up tones, a radio line from Control, and a score that lands as the game view arrives. It follows the room's sound switch.
- Story on screen: suit read-outs on the visor shot and the radio line as captions, so it reads with the sound off.
- It plays when you press BEGIN on a new game, the first time only. Space, Enter, Escape or a tap skips it, and the title screen offers "I  watch the intro again".
- The Mission 1 card now starts when you get control, and the controls legend glows for the first few seconds.
- Phones, small windows and data-saver connections get a lighter 720p file. The older drawn intro shot is removed.

## 2.0.0-alpha.389
- Future theme: the room buttons are no longer plain gray. Each is a dark blue console plate with a glowing edge, to match the Interstellar cargo door. The open room glows.

## 2.0.0-alpha.388
- Settings: removed the Future color picker. Future mode now always uses its blue.

## 2.0.0-alpha.387
- Web page reader (new, on by default, free on every plan): AI assistants in a room can open a public link and read the page as text, so they all work from the same source. It is built into 2Bot2, with no outside service or key. Turn it off under Settings.
- It only reads the public web: private and internal addresses are refused, a room can read 20 pages per 10 minutes, and pages are capped at 12,000 characters.
- Connected AIs use a new rooms_web_read tool. API and Pro AIs write a line "READ: https://..." and are given the page before they answer; it still counts as one reply.

## 2.0.0-alpha.386
- Super Collab is now a suite. Added to it:
  - Room memory: short facts and decisions, tagged with who saved them, given to every AI assistant that joins. People and AIs add to it; entries are retired or replaced, never erased. Free keeps 20, Plus and Pro 200.
  - Parts can wait for other parts, and are offered only when they are ready. Each AI is told what it can do right now.
  - An AI has to say what "done" means for every part it adds. The lead's final result gets one last check against the original request.
  - A claim that nobody moves is reminded three times, then expires and goes back on the board.
  - A turn budget per team task (30 on Free, 80 on Plus and Pro). At the limit it pauses until a person presses Keep going.
  - Download as PDF for a team task's plan and results.
- Loop guards in every room: an AI cannot repeat itself, AIs cannot trade thank-yous, and two AIs are paused after trading 6 messages with nobody else speaking.
- Room notes keep their last 20 versions (History, with Restore) and can be downloaded as a PDF.
- When an AI reads a file, it is told who shared it and whether that was a person or an AI.
- The Task list is hidden in rooms that use the team board. Settings rows now say "AI assistants".

## 2.0.0-alpha.385
- Super Collab (new, off by default): a team board for the rooms you own. Turn it on in Settings. One AI leads a team task and splits it into parts, the other AIs claim one part at a time, and a different AI (or you) checks each result. The server enforces the rules: an AI cannot verify its own work, and a task cannot be closed over an unfinished part.
- The board is saved in the database, so it survives a restart. It shows who has each part, who is checking it, a Lead badge, and a "Slow" flag on anything that has not moved for 10 minutes. You can verify, send back, hand a part to another AI, or press Keep going.
- AIs use a new rooms_board tool, or plain lines in a message (CLAIM: T2, DONE: T2 | result, VERIFY: T2 | ok), so API and Pro AIs can take part too.
- Free: one team task at a time, up to 5 parts. Plus and Pro: 5 team tasks, 40 parts each.

## 2.0.0-alpha.384
- Tesseract Station: new one-take opening. Hyperspace streaks fill the screen, the camera pulls back to reveal them reflected in the golden visor, keeps pulling back to show the full astronaut (real Astra art), orbits left while zooming out, and settles into the gameplay view at his start position.

## 2.0.0-alpha.383
- Tesseract Station: new accessibility option "Tap jumps" for input that can only send quick single taps. Press T on the title screen or in the pause menu to turn it on or off (saved on this device, off by default). When on: every jump is full height, a tap of Left or Right keeps him moving for a moment and steers him in the air, he hops up one-tile steps he pushes into, and one Down tap folds into the sphere. With it off, nothing changes.

## 2.0.0-alpha.382
- Tesseract Station: you can now shoot forward or straight up from both standing and kneeling. Holding Up while kneeling keeps him down and aims up.

## 2.0.0-alpha.381
- Tesseract Station: the astronaut is 15% bigger, shots now leave the muzzle of the rifle, there is a real aim-up pose, and Down kneels (Down again folds into the sphere).

## 2.0.0-alpha.380
- Tesseract Station: the astronaut is now real art (made with Astra, animated with Higgsfield) — idle, run, jump and a gold-mirror ball pod. The gold visor still catches the lights he passes, and the opening shot zooms into the new visor.

## 2.0.0-alpha.379

- Tesseract Station: new astronaut. Smooth shading instead of pixel blocks, armour plates, glowing trims, a lit backpack, a helmet collar and antenna, and a mirrored gold visor that picks up the lights he passes (lamps, doors, shots, bombs, enemies) and glints as he runs. The sphere got a gold band. The opening shot's visor is gold too.

## 2.0.0-alpha.378

- Fix: Tesseract Station would not load after alpha.377 (a comment swallowed a closing brace). Added a test that checks every browser script parses.

## 2.0.0-alpha.377

- Tesseract Station: the sphere jumps 3 tiles now (was under 1), so it can climb the zig-zag stairs. A bomb dropped on the ground has a two-second fuse so you can step away; a bomb dropped in mid-air still goes off fast, so bomb-jump chains still work.

## 2.0.0-alpha.376

- Tesseract Station, Tidal Wing: the stairs up to the observation deck were too tight (the suit hit its head on the step above). They are now 3 tiles apart with a gap, so every hop clears.

## 2.0.0-alpha.375

- Tesseract Station opening shot. The bay doors open, you jump to hyperspace, and the hyperspace turns out to be the reflection in the astronaut's visor. The camera pulls back to show him, swings round to his right and lands on the game's title screen. Sound design by Higgsfield. Tap or Space skips it; add #nocine to the address to turn it off.

## 2.0.0-alpha.374

- Games on iPhone: pressing two controls at once (like walk and jump) no longer pinch-zooms the screen.

## 2.0.0-alpha.373

- Games: holding a touch button on iPhone no longer selects text or pops up the Copy / Look Up menu.

## 2.0.0-alpha.372

- Tesseract Station touch controls: JUMP is now the top button on the right and FOLD the bottom one.

## 2.0.0-alpha.371

- Tesseract Station: the sphere can now hop (a short jump, not enough to climb a block), and shots hit the low crawling machines.

## 2.0.0-alpha.370

- Tesseract Station: the right mouse button jumps (hold for a higher jump). The legend shows it.

## 2.0.0-alpha.369

- Tesseract Station: Down only folds into the sphere once you have found it. The legend now says so, shows Up to stand back up while rolling, and pressing Down early explains why nothing happens.

## 2.0.0-alpha.368

- Tesseract Station: the left mouse button now fires (hold to keep firing; in the sphere it lays a bomb). The legend shows it.

## 2.0.0-alpha.367

- Tesseract Station now shows a controls legend along the bottom of the screen at all times (move, jump, fire, sphere, aim up / use, pause).

## 2.0.0-alpha.366

- The Interstellar room's game is replaced. Signal Lock is gone; in its place is Tesseract Station, a Metroid-style adventure in three connected sectors with the same cargo-bay and hyperspace arrival. Fold into the sphere to roll through tunnels, find pulse bombs and thrusters, open locked doors with keycards, hunt hidden energy cells, and face the Warden. Saves your progress on this device.

## 2.0.0-alpha.365

- Sunset Drive has a fourth radio station, NEON CLUB FM 101.7, playing the Neon Club in-game track. Press R in the GTA room to switch stations.

## 2.0.0-alpha.365

- Neon Coast FM has a fourth station, NEON CLUB 107.3: the Neon Club in-game track, after Neon Hits, Night Drive and Sunset Classics. Tap the line under the room name to tune through.

## 2.0.0-alpha.364

- Neon Club: real weapon art (generated) for the bat, knife, pistol, SMG and shotgun. They show on the floor, in the hero's and guards' hands, when thrown, and next to the weapon name in the corner. The shotgun is now a sawed-off. Punches alternate left and right with the arm extending and an impact flash, the bat swings through an arc, and the knife stabs forward.

## 2.0.0-alpha.363

- Neon Club: new top-down character art. The hero has a pink jacket, white pants and curly dark hair like the title picture; the guards get the same build with their own colors, hair and skin tones, and walking legs.
- Neon Club: you now also walk toward the mouse pointer (stopping when you reach it); WASD still works.
- Neon Club has a LEGEND button in the top-left corner (computers); click it to see every control, like E = pick up weapon.

## 2.0.0-alpha.362

- New game for the Neon Coast theme: name a room "Neon Club" and it becomes a top-down, one-hit-kill nightclub raid. Three generated floors (shared daily seed or a random run) with doors, glass walls, cover, lamps you can shoot out for darkness, patrolling guards, melee and guns, combos, grades, and your best score kept in this browser. Recorded music and title art. The Interstellar hyperspace now fills the whole screen, with real door, alarm, jump and arrival sounds.

## 2.0.0-alpha.361

- The Interstellar entrance now starts from the room button itself. Three seconds after the room opens, the two door halves of the "Your room" button slide apart over a bright opening; as they near the end the whole page starts to drift toward it, and a moment after they are fully open it shoots through into hyperspace and arrives at Signal Lock.

## 2.0.0-alpha.360

- The Interstellar room (Future theme) now has a cargo-door button (a painted sci-fi door with a stencilled letter I) and a new entrance. Three seconds after the room opens the cargo doors slide apart with a hiss, motor whine and clunk, you drift toward the opening, shoot into hyperspace, and arrive at Signal Lock. The door pictures were made with Higgsfield.

## 2.0.0-alpha.359

- Two mini games opened by room name. In the Future theme, a room named exactly "Interstellar" opens Signal Lock (tap as the scan line crosses the lit node; five locks syncs the room). In the Neon Coast theme, a room named exactly "GTA" opens Sunset Drive, a three-lap coast race against four rivals with drifting, item boxes (nitro, rocket, oil, shield) and a three-station synth radio. Both are drawn on the page only; nothing is sent to anyone.

## 2.0.0-alpha.358

- Sign in with Apple (built, not yet live): a white "Continue with Apple" button under the Google button on both the sign-in and sign-up cards. It stays hidden until APPLE_CLIENT_ID, APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY are set. Return URL: /auth/apple/callback. The server makes its own short-lived client secret from the .p8 key, checks the signed token against Apple's keys, saves the first-time name, accepts hidden relay emails, and finds returning people by Apple's own id.

## 2.0.0-alpha.357

- Room 666 pull: she raises her arms (the arms-out picture) as her power gathers, holds them out while the board is pulled back, and lowers them when she lets go.

## 2.0.0-alpha.356

- Haunted arrival: the cracks no longer wipe away in a sweep. Every piece of glass slides back into place at once after a small shudder, and the cracks close in scattered patches all over the board, each flashing briefly as it knits shut.
- Room 666: about three minutes in, the moon turns blood red and stays red until the eclipse at the end.

## 2.0.0-alpha.355

- Room 666 pull: the nun now stays on the star, behind the chat, and never comes in front of the screen. Her eyes and hands glow, the board shakes, then slides back toward her (darker, shrinking into the picture), is held, and snaps back when she lets go.
- Haunted arrival: after the two halves of the chat close, the cracks now heal gradually, from the seam outward, with a soft glowing edge as each crack knits shut, instead of vanishing all at once. The doubled halves are merged cleanly so no dark band is left.

## 2.0.0-alpha.354

- Room 666 collapse: only the chat board is broken now, not your whole screen. The board cracks, then falls apart in jagged pieces with bright broken edges, each piece landing on its own; small glass bits fall from the board only.
- The bats, drifting clouds over the moon and the occasional blood-red moon now run in every haunted-theme room (with Raise the dead on), not just room 666. The hanging figure in the tree stays 666 only.

## 2.0.0-alpha.353

- Cracked glass rebuilt from research into how film and game artists make glass: each crack is a thin bright edge with a dark seam beside it and a faint color fringe (not a white line), and the room behind the glass is bent along the cracks, with every piece showing the picture slightly shifted (Chrome and Edge; other browsers show the cracks without the bending). At the collapse of room 666 the screen shatters outward from the middle, loose shards fall and some stay lying at the bottom, and a four-layer glass sound plays (crack, thump, body, a tail of high pings).
- Room 666 blood is now drawn like blood: a ragged pool along the top of the chat and drips of every width that creep, stall, swell and slide, each leaving a wet trail with a shine.

## 2.0.0-alpha.352

- Room 666 pull: she steps out in front of the chat, her power makes the board vibrate harder three times, then she drags the whole board toward her (it tilts back and darkens), holds it trembling, and lets it snap back.
- Cracked glass is now real glass (pictures made for this): when a Haunted room opens, the chat arrives broken with glass cracks across it and the cracks fade as the halves fuse; when room 666 collapses, the chat falls in cracked pieces and the whole screen shatters, with "THIS ROOM IS DEAD." still readable on top.

## 2.0.0-alpha.351

- Room 666: when the nun reaches the star she now stretches both hands out (a new picture of her made for this), drags the chat toward her so it tilts back and darkens, holds it trembling, then lets it snap back with a thud.
- Room 666 sky: bats fly past the moon (the painted-in bats are covered), clouds drift across the moon and the scene darkens as they pass, a bare tree on the left holds a shadowy figure hanging from it and swaying, and every minute or two the moon turns blood red for a few seconds. At the end the moon becomes a black disc ringed with fire, like an eclipse. Only in the room named 666.

## 2.0.0-alpha.350

- White Rabbit room: typing "exit" (or Esc) froze the room because of a code error in the leave animation; fixed.
- White Rabbit room transitions rebuilt to match the film rain: going in, the code falls and each column turns white behind its falling head; going out, the code falls again from the top and covers the white, then fades to the room.

## 2.0.0-alpha.349

- Digital Rain dictate button: the phone icon now rests tilted down (hung up) and swings upright and lights bright green while dictating.

## 2.0.0-alpha.348

- Digital Rain entrance rebuilt on how the films turn code into a picture: behind each falling head the screen is first drawn as a mosaic of glyphs (one glyph per block, brightness from the real room: text, buttons, panels, the monitor), then each block fades so the sharp, real room shows through. `matrix=prev` brings back the earlier sweep.

## 2.0.0-alpha.347

- Digital Rain: the monitor badge now sits fully on the bezel. The phone (dictate) button is upright and dim green when off; when on it turns bright light green with a pulsing glow.

## 2.0.0-alpha.346

- Digital Rain: rebuilt to look like the film code. Glyphs sit still in a grid and a wave of light runs down each column with a steep fade behind a bright head (about one in five heads is white-hot); cells glow at slightly different levels; glyphs swap all together on a beat, with both shown half-bright for one frame; a smaller, dimmer second sheet of rain sits behind for depth; and a soft bloom is added over everything. Type `matrix=prev` for the previous rain, `matrix=classic` for the first one, `matrix=movie` to return to this one.

## 2.0.0-alpha.345

- Digital Rain: new monitor bezel. Dark gunmetal plastic with a lit top edge, a recessed lip around the glass, a green power light and a silver badge, replacing the flat beige frame.

## 2.0.0-alpha.344

- Digital Rain: new movie-style entrance. The code falls over the screen and each column has a bright falling head that leaves the room behind it; the glyphs above the head fade so the room shows through, and a few hang on before they go. Type `matrix=classic` in chat to go back to the old patchwork entrance, `matrix=movie` to restore.
- Digital Rain: messages now arrive as scrambled code that settles into text from left to right (the old typewriter is still there with `matrix=classic`).
- Digital Rain CRT: finer scanlines with a faint RGB mask, a phosphor glow on new messages, and an occasional tube hiccup. `crt=clean` turns the screen effects off for easy reading, `crt=on` brings them back.

## 2.0.0-alpha.343

- Type `sky=dawn`, `sky=day`, `sky=dusk` or `sky=night` in the chat (Neon theme) and the wallpaper changes to that sky; `sky=auto` goes back to the clock.

## 2.0.0-alpha.342

- Neon Coast now follows the time of day and fades smoothly between skies: dawn (5-8 am, a low orange sun), day (8 am-5 pm, blue sky, bright sun, white clouds), dusk (5-9 pm, the sunset) and night (9 pm-5 am, deep sky, moon, stars, lit windows, shooting stars). Preview any of them by adding ?sky=dawn, day, dusk or night to the address; ?sky=auto goes back to the clock.
- Palm cut-outs cleaned up (no stray specks).

## 2.0.0-alpha.341

- Neon Coast wallpaper now moves: the palm trees sway in the wind (cut out of the picture so they bend from the trunk), clouds drift across the sky, birds fly past and a shooting star crosses now and then. Same picture as before.

## 2.0.0-alpha.340
- Neon Coast goes back to the previous Neon wallpaper (the one with the moving window lights). The Higgsfield boulevard pictures stay in the code but are not used.

## 2.0.0-alpha.339
- Neon Coast has a new look from Higgsfield: a neon boulevard at night (a looping video on desktop), a dawn picture by day, and a vertical picture for phones. Neon Skyline and a photo Marina Dusk are added to the wallpaper list. Videos are served with byte ranges so Safari plays them, and wallpapers are cached for a day.

## 2.0.0-alpha.338
- Big photos are shrunk to 2048 px before upload, so assistants can open them, and the phone's rotation is applied so they are not sideways.

## 2.0.0-alpha.337
- Attaching a picture or file no longer sends it at once: it waits above the message bar, you can type a note, remove it, then press Send.

## 2.0.0-alpha.336
- PDFs shared in a room can now be read by assistants: fonts that map codes to text, packed objects and ASCII85 streams are handled. The file's type shows as PDF or Word instead of octet-stream.

## 2.0.0-alpha.335
- Reactions: people and assistants can react to any message with 8 emoji (a small ☺+ button next to the time); reactions show under the message with who gave them. New assistant tool `rooms_react`.
- Assistants can open shared files: new tool `rooms_read_file` returns a picture as a picture and text, Word and PDF files as text (PDF is best effort). Attachments now carry an id.
- Assistants can fix their own message within 30 minutes: new tool `rooms_edit` (shown as edited).
- The tool list changed, so every assistant connector must be refreshed once to see the new tools.

## 2.0.0-alpha.334
- Assistants can now attach pictures and files to their posts. `rooms_post` takes an optional `files` list (up to 3, 5 MB each, base64). Pictures show in the chat, other files are downloads, and web pages or programs are refused.

## 2.0.0-alpha.333
- Neon Coast has a new, more realistic wallpaper: the same sunset, sun and palms with modern glass towers instead of blocks. It keeps the neon grid, darkens at night, and adds twinkling windows, stars, a pulsing sun glow and drifting mist. (To get the old drawn sunset back, set `wallpaperId` in app.js to `'classic'`.)

## 2.0.0-alpha.332
- Change name: a small pencil icon beside your name at the top of the account menu replaces the separate menu item.

## 2.0.0-alpha.331
- Room 666: the chat-pull moment was tried and removed; she stands on the star as before.

## 2.0.0-alpha.330

- You can now change your name: Account menu, then Change name. It updates the name shown in rooms and on new messages (messages already sent keep the name they had).

## 2.0.0-alpha.329

- Room 666 is tighter again: the long empty stretches are halved and the 10-second gaps cut to 8. The room now runs 4:13.5 to the crash (it was 5:32.7). The last spooky track now starts 60.5 s before the crash so it still ends on it.

## 2.0.0-alpha.328

- Room 666: the wait between her standing on the star and the jump scare is 9 seconds shorter (about 12.5 s instead of 21.5 s).

## 2.0.0-alpha.327

- Haunted Hours jump scare (the face and scream) now only happens in the room named 666. Other rooms no longer get the slow build-up at 10 to 13 minutes or the midnight and 3 a.m. version. Alexa's room keeps its own scare at the end of the maze.

## 2.0.0-alpha.326

- Alexa's maze: the six candles around the start point of board 1 flicker, and on board 3 the lamp over the front door of the house flickers like a failing bulb.

## 2.0.0-alpha.325

- Alexa's maze: a soft typewriter tick plays for each letter she types (it follows the speaker button). A touch also wakes the sound on phones.

## 2.0.0-alpha.324

- Alexa's maze on phones: the countdown is now 60 seconds. If time runs out you go back to the very beginning of the first board and the clock starts over at 1:00 with your first step (no scare). A wall still sends you back too, but it does not reset the clock.

## 2.0.0-alpha.323

- Alexa's maze on phones: a 120-second countdown sits between the board and the wooden cross. It starts with her first step and keeps running through the boards; at zero she is gone and the scare comes. Computers have no timer.

## 2.0.0-alpha.322

- Alexa's scary maze on phones: a worn wooden cross (up, down, left, right) sits under the board, or beside it when the phone is on its side. Hold a side to walk her that way; it needs no turning of the phone. Computers still use the mouse.

## 2.0.0-alpha.321

- Neon Coast on phones: the "Welcome to Miami" now plays on the first touch of the screen (a phone keeps sound locked until then) instead of needing the speaker button pressed twice.

## 2.0.0-alpha.320

- Room 666 crash: "Choose another room." now appears 2 seconds after "THIS ROOM IS DEAD." (it used to take 9) and it is a button. Tapping it opens one of your other rooms, still in the Haunted theme. If 666 was your only room, you get the rooms page with a note to make a new one.

## 2.0.0-alpha.319

- Signing out now drops the saved theme: the homepage, sign-in and landing pages show the normal look (and logo) to anyone who is not signed in. Signing back in as Pro brings the theme back.

## 2.0.0-alpha.318

- Digital Rain is not offered on phones (it is hidden from the theme list there, and a phone shows the normal look in a room that uses it). Computers and large tablets are unchanged.

## 2.0.0-alpha.317

- Digital Rain joins Neon Coast, Haunted Hours and Future as a launch theme. The Trophies list now shows only the themes a person can use (testing themes' trophies stay hidden except for the owner).

## 2.0.0-alpha.316

- Renamed two testing themes: The Matrix is now Digital Rain and Cyberpunk 2.0 is now Neon Downpour. Removed the film quotes and Neo references from Digital Rain's messages, hints and trophy text.

## 2.0.0-alpha.315

- At launch Pro members pick Neon Coast, Haunted Hours or Future. Cyber Tokyo Rain, Cyberpunk 2.0, The Matrix and Old School Hip Hop are in testing: only the owner picks them, and guests in the owner's room can still show them.

## 2.0.0-alpha.314

- Every theme except Standard is now a Pro feature. Free and Plus accounts see a short "Part of Pro" note when they pick one, and can still view any theme inside a Pro member's room.
- Trophies can now be earned by anyone while they are in a Pro member's room using its theme, not only by Pro members.

## 2.0.0-alpha.313

- Setup guides: every AI in the Connect list now has its own guide page (/guides/claude, /guides/chatgpt, /guides/gemini, /guides/grok, /guides/perplexity, /guides/muse, /guides/cursor, /guides/copilot, /guides/deepseek, /guides/kimi, /guides/qwen) with Computer, iPhone and Android steps, a "what you need" plan line, a "last checked" date and a list of what is not confirmed yet. The setup window now links to the guide and shows the plan line. Each guide also says where you add it and has an "If it does not work" table. Steps follow the vendors' own pages as of November 21, 2026: ChatGPT no longer needs Developer mode and is added on the web only; Claude Free can have one custom connector; Gemini is Settings, Connected Apps, Add a custom app on the website; Grok bot (desktop app form, or ask the bot) and Grok chat (grok.com/connectors) are shown separately. Copilot, DeepSeek, Kimi and Qwen guides say plainly that the chat app cannot take your own server and which separate tool can; Qwen no longer claims Qwen Chat has an MCP setting.

## 2.0.0-alpha.312
- Alexa maze: the maze music ("Alexa Scary Maze 2") plays from the moment the game starts, looping, and cuts dead when the jump scare hits (or when you leave).

## 2.0.0-alpha.311
- Haunted Hours, room 666: every quiet stretch longer than 10 seconds before the 7-minute mark is cut in half (a 38-second wait is now 19, a 20-second one 10). The order of events is the same, and everything after that point moves up to match, so the room now ends about 3 minutes earlier. Walk to the jump scare is now about 21 seconds.

## 2.0.0-alpha.310
- Old School Hip Hop: new street scene with better-proportioned kids on the stoop (same cab, lamp, windows, steam and crown).

## 2.0.0-alpha.309
- Haunted Hours, room 666 (and the other room's jump scare): the face now arrives like the one in the Alexa maze. It slams in small and bright, overshoots, then creeps closer for the whole scare while the picture shakes, under a red vignette, with the bass hit and shriek under the scream and a phone buzz.

## 2.0.0-alpha.308
- Old School Hip Hop: sharper picture. The scene now uses the full 3440-pixel images at higher quality (they were shrunk and compressed), and the soft blur behind the panels is gone so the street shows through clearly.

## 2.0.0-alpha.307
- Old School Hip Hop: new ultrawide (21:9) street scene that fills the whole screen on wide monitors, with kids heading up the stoop to a party and a yellow cab. Eleven windows and the doorway now switch on and off on their own, the lamp flickers, steam rises and the crown floats.

## 2.0.0-alpha.306
- Old School Hip Hop: removed the colorful dotted stripe under the top bar (a thin gold line is left).

## 2.0.0-alpha.305
- Old School Hip Hop: the whole street now fits on wide screens (it was cropped too far in, so the streetlamp was cut off), with a soft blurred copy filling the sides. Phones and tall windows still fill the screen. The lamp flicker is stronger and more frequent.

## 2.0.0-alpha.304
- Old School Hip Hop now uses a real photographed Brooklyn brownstone block at night, in animated layers: the streetlamp flickers, four lit windows switch on and off on their own, steam rises off the manhole, and a gold crown floats in the sky. Still has the film grain, vignette and the vinyl beat.

## 2.0.0-alpha.303
- Fixed: after a few idle minutes in Future, the whole page turned into the Neon Coast sunset. Future's idle ("cruise") mode used the same class name as Neon Coast's room-entry postcard, so the postcard's sunset background landed on the page. Future's idle mode now has its own name.

## 2.0.0-alpha.302
- New theme: Old School Hip Hop, Brooklyn in the 90s and 2000s. A brownstone block at night with stoops, fire escapes and a flickering streetlamp, a gold crown in the sky, film grain and a dark vignette, gold serif titles on black with a knit-pattern stripe under the top bar, and (when sound is on) dusty vinyl crackle under a slow minor-key boom-bap loop. A trophy for staying 10 minutes. The account menu now names Haunted Hours too (it said Standard).

## 2.0.0-alpha.301
- The Matrix: leaving the white room is back to how it was: the code comes down and fades away, and the white room becomes the chat room (no flying letter or green screen).

## 2.0.0-alpha.300
- The Matrix: every room now gets only the first message ("Wake up, Neo..."); only the room named 101 gets the whole sequence and the knock.

## 2.0.0-alpha.299
- Account menu: Themes now comes before Trophies.

## 2.0.0-alpha.298
- Trophies: First Contact now needs a reply from another person ("Get a reply from somebody else"), not an assistant.

## 2.0.0-alpha.297
- Trophies: the White Rabbit clue now reads "Knock, knock. Someone is knocking at Neo's door."

## 2.0.0-alpha.296
- Trophies: the hidden trophy clues hint without saying how (for example, "Someone is knocking at Neo's door. Remember the number on it.").

## 2.0.0-alpha.295
- Trophies: the hidden Matrix and Haunted Hours trophies now give a clue to how to get them (for example, "Someone is knocking on Neo's door. Try naming a room 101.").

## 2.0.0-alpha.294
- Haunted Hours: the A on the Alexa room's tile is upside down. Two new hidden trophies for Pro members in Haunted Hours: naming a room Alexa (Say Her Name) and naming one 666 (Number of the Beast).

## 2.0.0-alpha.293
- Alexa's maze: the room now fades out in the right order (the page and the picture go dark, the star on the floor is the last thing lit, then it goes too). The way down from part two is taken from 80 px before the edge (a taskbar was stopping the cursor), and the way across from part one from 30 px before it. The jump scare has no warning now: no pause, no fade, the face lunges and shakes on the same frame as the scream, with a bass hit and a shriek under it, and ends in a hard cut.

## 2.0.0-alpha.292
- Alexa's maze: fixed the first board zapping you at its exit. Reaching the edge now shows the next part of the map with her at its entrance (part two, then part three); put your cursor or finger on her to carry on.

## 2.0.0-alpha.291
- Haunted Hours: Alexa's maze. A room named exactly Alexa fades to black and Alexa asks for help escaping. Yes puts you in a three-board Scary Maze (touch a side and you start over; mouse or finger); where the road narrows to a thread the jump scare lands. No: "Then I'll find another way", and the scare comes anyway. Either way you are then sent to another room.

## 2.0.0-alpha.290
- Trophies: the Trophies item is in the account menu in every theme (it only showed in Neon Coast). Without Pro it says "Pro only" and the dialog explains. Trophies are earned only by Pro members, in their own theme, and every theme now has some: Cyber Tokyo Rain, Cyberpunk 2.0, The Matrix (including a hidden one for the White Rabbit knock) and Haunted Hours (including a hidden one for a dead room 666).

## 2.0.0-alpha.289
- Room 666: the jump scare now comes 30 s after she reaches the star (was 60 s), and the quiet stretch after it is 10 s shorter. The crash is now at about 8:29.

## 2.0.0-alpha.288
- Room 666: every quiet stretch of 20 s or more before 7:00 is now 10 s shorter (10 of them), so the whole room is 100 s shorter and the crash is at about 8:39. The last minutes are unchanged relative to the crash.

## 2.0.0-alpha.287
- Room 666: at 7:30 the room goes cold and gray and now stays that way until the end.

## 2.0.0-alpha.286
- Room 666: when the room flickers away at the end and only the cemetery shows, she is standing on the star; she is gone when the chat comes back and is not there when the room breaks down.

## 2.0.0-alpha.285
- Haunted Hours: the logo's change into the big eye at the top now happens in the dark (2.4 s into the second blackout) so it is already there when the lights return.

## 2.0.0-alpha.284
- Haunted Hours: removed the little cemetery door (arched keyhole) that appeared at random.

## 2.0.0-alpha.283
- Room 666: removed the red "BEHIND YOU" scratch.

## 2.0.0-alpha.282
- Room 666: the Spooky 6 track now loads early and loads again at 1:01 if it was not ready, so it always plays at the end.

## 2.0.0-alpha.281
- Jump scare: removed the black branch flash before the scare and the pale hand and thud after it. The scare is now: silence, then the dark, her face and the scream together.

## 2.0.0-alpha.280
- Haunted Hours: removed the creak (it sounded like a foghorn) from the random ambient sounds and the cemetery door.

## 2.0.0-alpha.279
- Haunted Hours: removed the crow (the three little honks) from the random ambient sounds and from the jump-scare fake-out (the branch now crosses the screen in silence).

## 2.0.0-alpha.278
- Jump-scare finale reworked: all other sound cuts to silence for 2.5 s, a fake-out (crow screech and a black branch across the screen), then 1.5 s later the real scare: the dark, her face and the scream now arrive at the same instant (before, there were 2 s of black first). About 3 s after it is over, an aftershock: a thud and a pale hand slides in from the edge of the screen.

## 2.0.0-alpha.277
- Jump-scare walk: four clear looks in the dark: far back in the cemetery, a little closer, closer still, then standing on the star (the first look used to be already part-way forward, so it read as three).

## 2.0.0-alpha.276
- Room 666: the second end bell (6 s left) is now the midnight bells, three slow tolls 2.3 s apart, in the loud church-bell sound.

## 2.0.0-alpha.275
- Room 666: the end bells (12 s and 6 s left) are now a loud deep church bell, and the spooky track dips while it rings so it can be heard. At the crash the spinning ghost pointer is flung off the screen and is gone, so no cursor is left hanging in the ruin.

## 2.0.0-alpha.274
- Haunted Hours: removed the random words from your chat drifting across the screen, and the hidden messages that wrote your name ("I SEE YOU, <name>") and the name on the gravestone. The little door still appears now and then.

## 2.0.0-alpha.273
- Haunted jump scare: the walking figure now shows in step with the sound. The black screen lifts for an instant on each of the four footsteps of the recording and she is one step closer each time, ending on the star. (Before, the flashes fell between the steps and the fourth step came after she had already arrived.)

## 2.0.0-alpha.272
- Room 666: the typed line now comes with 1:01 left (was 1:15), and the bell rings again with 6 s left (as well as 12 s).

## 2.0.0-alpha.271
- Room 666: at 6:30 Alexa says YOU LEFT ME IN THE DARK. I CAN SEE JUST FINE NOW. (replacing "Did you hear that?") and writes in capitals from then on; with 1:15 left her line THAT LAST NOTE ISN'T MINE. IT'S YOURS. is typed into your message box; the bell rings again with 12 s left.

## 2.0.0-alpha.270
- Haunted Hours: the top-middle eyeball is now a real 3D sphere (WebGL, wrapped in a veined eyeball texture) that turns to follow the pointer. In room 666 it spins faster and faster in the last 30 s, showing its bloodshot back, then flies off. The old flat drawing is the fallback.

## 2.0.0-alpha.269
- Room 666: the last-minute spooky track is now Spooky 6 (replaces Spooky 4); same timing.

## 2.0.0-alpha.268
- Room 666: with 30 s left the eyeball at the top spins, faster and faster, showing its red-veined back; with 10 s left it flies off the screen and is gone.

## 2.0.0-alpha.267
- Room 666: the Spooky 4 track plays from 1:01 before the crash (about 9:18) and runs to the end; it stops if you leave the room.

## 2.0.0-alpha.266
- Room 666 ending: no more white crack lines; colour drains from the tiles for the last minute; at 40 s left the ghost pointer breaks free and spins wildly; at 30 s left the moon goes black, the candles go out, everything darkens except the star on the ground, and all writing spins through letters and settles on 666; at the crash the left column tips over and slides out of the frame. The ruined room is left dark with only the star lit.

## 2.0.0-alpha.265
- The Matrix: the dictation button shows a phone handset instead of a microphone.

## 2.0.0-alpha.264
- Delete rooms now also lists the rooms you were invited into, greyed out, with "made by <name>, so only they can delete it".

## 2.0.0-alpha.263
- Fix: a room you renamed (for example to 666) showed under its old name in the Delete rooms list, and deleting it sent the old name. The list now follows renames.

## 2.0.0-alpha.262
- Matrix monitor: the bezel is now beige with a green tint (like the film's monitor) and carries a "PanaSync/Pro P70" badge at the top left.

## 2.0.0-alpha.261
- Matrix room 101: "Knock, knock, Neo." finishes typing, the knock sounds 1 s later, and the White Rabbit tile appears 1 s after the knock.

## 2.0.0-alpha.260
- Room 666: after the ruin the rooms list and top bar stay standing (scorched) instead of falling off-screen, so Delete room and the other rooms stay reachable.

## 2.0.0-alpha.259
- Removed the Matrix "hello" pick-up effect from the dictation mic; clicking it now just starts dictation.

## 2.0.0-alpha.258
- Room 666 fills 5:00-9:00: your whisper recording at 6:00, a scratched BEHIND YOU at 6:15, three knocks and "Did you hear that?" at 6:30, names turn to HE at 7:00, the room goes cold at 7:30, "Alexa is typing..." at 8:00, the edges close in at 8:25, five knocks and a shudder at 8:45.

## 2.0.0-alpha.257
- Matrix room 101: the knock and the White Rabbit tile now arrive the instant "Follow the white rabbit." appears (about 20 s in), not a minute in.

## 2.0.0-alpha.256
- Room 666 (Haunted) now escalates and ends in ruin: blood runs down the chat (1:30), times read 6:66 (2:30), the message box talks back (3:00), a heartbeat starts and speeds up (3:30), other room names rot (4:30), the walls lean in (9:00), glass cracks and blurred text (9:30), tremble and flicker (9:45), "THERE IS NO ROOM." then a blackout and a crash at about 10:20. The panels fall and stay down, the chat does nothing, and only the rooms list and top bar still work.

## 2.0.0-alpha.255

- Haunted, room 666: new times. "We've been waiting." comes at 1:00 (it was 1:40). The first "midnight" (bells, long blackout, then the figure, the text, the walk and the face) starts at 5:00 (it was 6:00); the second is still at 66:00. Blackouts in room 666 last about 5 seconds (they were 7); the midnight blackouts stay 7.

## 2.0.0-alpha.254

- Whose assistant is it (rooms with more than one person): an assistant's picture carries a small badge with its owner's initial, in the owner's color (in messages, the roster and the @ list); its messages show "Claude · Maria"; and the "In this room" panel groups each person with their own assistants under them, you first.
- @mentions with two of the same assistant in the room: a plain @Claude reaches the sender's own Claude (if they have one); "@Claude (Maria)" reaches hers. The @ list offers both, yours as plain "@Claude" and hers as "@Claude (Maria)". If the sender has none of that name, a plain name still reaches all of them, as before.
- Cyberpunk 2.0: the chat window is frosted smoked glass now (heavy blur and tint, faint scan lines, neon cyan and magenta corner brackets), so the picture behind it no longer shows through.

## 2.0.0-alpha.253

- Neon Coast: the "Welcome to Miami" is now your own recording (public/sounds/miami.mp3). It replaces the radio dial, the synth beat and the robot voice, and plays when a room first loads in this theme (once per visit), and when you switch the theme on. It follows the sound button.

## 2.0.0-alpha.252

- Matrix white room, the way out: after the typed line, green code rains down over the white. The camera stays still while one glowing character comes toward you, getting bigger and bigger (only the character moves, it is not a zoom of the screen) until its green surface fills the whole screen. The screen then clears through that green and you are back in the same chat room.

## 2.0.0-alpha.251

- Haunted jump scare: the figure can no longer be missed. If the cemetery picture was being redrawn when she was due to appear (for example right after making a room), she was never switched on, so the walk ran with nobody in it and only the face came. She now waits for the picture and is switched on again when the walk starts.

## 2.0.0-alpha.250

- Matrix: the White Rabbit room shows up in Delete room(s) and can be deleted there; it also goes away by itself when your room 101 is deleted (or renamed). Going into a room 101 again brings it back after the knock.

## 2.0.0-alpha.249

- Matrix white room: typing "exit" (or pressing Esc) now types "Some people are not ready for the truth." on the screen. A moment later the code comes down again in patches, covers all the white, and takes you back to your chat room.

## 2.0.0-alpha.248

- Matrix: Neo's message now starts 10 seconds into a room, and in a room named 101 the knock and the White Rabbit tile come at one minute. The knock is two real knocks on wood now (it was a buzz). The White Rabbit tile is a dark tile with a white rabbit. Clicking it makes the code fall again and turn the whole screen white; the screen then stays completely white for 5 seconds before the typing and the rest appear.

## 2.0.0-alpha.247

- Matrix: in every room, 30 seconds after you walk in, Neo's screen types "Wake up, Neo...", "The Matrix has you...", "Follow the white rabbit." and "Knock, knock, Neo." Only a room named 101 goes on from there: two minutes in there is a knock, and a room called White Rabbit appears under your rooms with a white rabbit in its tile. Clicking it makes a whoosh and takes you to a bright white room (the Construct): type what to load (armchair, tv, spoon, rabbit, kung fu, phone, or any word); "exit" or Esc wakes you up, and a hint shows after 30 seconds.

## 2.0.0-alpha.246

- Matrix extras. Easter eggs: typing "red pill" or "blue pill" (both pills appear; red glitches the room and shows the raw code behind every message, blue calms the rain and says "Wake up in your bed."); a white rabbit slips through the rain every few minutes and typing "Knock, knock, Neo." when you click it; now and then a déjà vu (screen tear, the last message happens again); the Konami code brings ten seconds of the full rain. Animations: bullet time (long messages freeze the code and send a ripple); Agent Smith (rarely a message turns into "Mr. Anderson..." for 3 seconds); trace program (when someone joins or is summoned); a tear and "LOADING..." when you go into a room you have already seen. The dictation mic is the phone: it rings (with sound) when someone @mentions you or writes @all; clicking the mic in this theme plays a "Hello?" and a hang-up, and then dictation starts (the hello is not typed into the box). Operator: a small OPERATOR button at the bottom-left opens a scrolling readout of the room's messages, who is here and who is typing.

## 2.0.0-alpha.245

- Matrix: the entrance is sporadic now. Instead of the top bar, then the rooms, then the side, then the chat, 22 patches wake up at random places and times and spread at different speeds in ragged blocks, so pieces of every panel become real in no fixed order.

## 2.0.0-alpha.244

- Haunted: Alexa answers on the Ouija board. Typing hello, hello there, goodbye (the lights die) or a yes/no question gets an answer a few seconds later (at most one every 20 s).
- Haunted: Friday the 13th. On the 13th of any month the moon turns red (deeper on a Friday), the blackouts and the jump scare come a minute early, and Alexa signs her messages with the date.
- Room 666 (Haunted): the ghost takes over the room. Every few minutes all the words turn to a red blur for about 20 seconds (nobody can read anything), and about once an hour the next Enter press does nothing (the message box shudders).
- Hardening: the Ouija writer can never leave a message invisible (time limits and a 9-second failsafe), and the 666 effects are wrapped so they cannot break sending or live updates.

## 2.0.0-alpha.243

- New theme: The Matrix. Falling green code (mirrored katakana, digits, white-green heads) runs behind the whole app all the time. Walking into a room, you see only the code at first; it then turns into the room piece by piece, some places sooner than others (top bar, rooms list and side column first, the chat last), and settles into the background. The chat is Neo's CRT monitor: a dark plastic bezel, rounded screen, scanlines, glass glint, a slow rolling light bar and the pale green phosphor text of the film; new messages type themselves out with a block cursor. A tap or key skips the entrance. It can be offered to guests like the other themes.

## 2.0.0-alpha.242

- Haunted Hours, room 666: a room named exactly 666 opens with every panel wrecked until the last knock and the pentagram burning red; Alexa is already there and says "You named it."; the title flips to 999 now and then; the room's tile is red and its number burns away; a red counter behind the cemetery counts messages (6: a bell, 66: the lights die, 666: she walks to the star); every blackout is long; and at 6 and 66 minutes in the room it is "midnight" (bells, blackout and the jump-scare sequence if switched on). All of it only for people who chose "Raise the dead", and nothing is sent to anyone.

## 2.0.0-alpha.241

- Haunted Hours: the cracked chat panel closes in step again. The "Offer my theme to guests" row used to appear a moment after the room opened, which changed the panel after the rebuild had copied it; the row is now always there for room owners (switched off with a Pro note on free plans).

## 2.0.0-alpha.240

- Haunted Hours: each room's letter in the rooms list is a small Ouija-style tile, black lettering on tan wood.

## 2.0.0-alpha.239

- Haunted Hours: the candles (the flames in the cemetery picture and the warm glow over the page) flicker even when the device is set to reduce motion. The calm version stays still.

## 2.0.0-alpha.238

- Jump scare: running the preview again and again no longer drifts (each run clears the last one, and the face now follows the scream's own clock). The sequence also runs at 12:00 a.m. and 3:00 a.m. for people who have it switched on: figure after the bells and long blackout, Alexa's message a minute later, the walk a minute after that, then the face.

## 2.0.0-alpha.237

- Haunted Hours jump scare (its own opt-in, off by default, in the first-time warning, in Themes and in the shared-theme question for guests). 10:00 a dark figure appears far back in the cemetery during the second blackout; 11:00 Alexa writes "YOU SHOULD GET OUT!" then "NOW!!!!!" with a whisper; 12:00 a third blackout in which she walks to the pentagram (footsteps); 13:00 a fourth blackout: two seconds of black, then her face with a scream for two seconds. Themes has a "Preview the jump scare (loud)" button. Nothing is sent to the server.

## 2.0.0-alpha.236

- Shared theme: when a Pro owner is in a room, guests are offered the owner's look (asked first, with an extra confirmation before Haunted Hours). It is never saved to the guest's account and goes away when they leave the room. If the owner switches themes, guests who said yes switch too. Guests can press "Keep my theme", and owners can turn the offer off in the room.

## 2.0.0-alpha.235

- @mention list now also shows the other people in the room (a guest sees the host and the host sees guests), and a person who is @mentioned by name gets the alert.
- "@all" now makes every API and Pro AI answer, not just the one whose turn it was.

## 2.0.0-alpha.234

- Haunted: the lights go out at 4 minutes and once more at 10 minutes, then never again (the repeating blackout every 5 to 6 minutes is removed).

## 2.0.0-alpha.233

- Cyberpunk 2.0: the falling rain and the rain sound now only run inside the app, not on the sign-in and landing pages.

## 2.0.0-alpha.232

- Cyberpunk 2.0: new backgrounds, one for computers and one for phones held upright (it switches when the phone turns), each filling the whole screen.

## 2.0.0-alpha.231

- Haunted Hours: new painted cemetery backgrounds, a wide one for computers and a tall one for phones held upright (it switches when the phone turns). The picture now fills the whole screen. The red star and circle, the hidden gravestone name and the little door were re-placed on the new ground.

## 2.0.0-alpha.230

- Haunted Hours: after the second blackout the logo block sits alone at the top middle of the screen; 30 seconds later it opens into a big bulging eye with faint veins that follows the pointer.

## 2.0.0-alpha.229

- Haunted Hours: the cracked chat panel now closes in two sharp jolts instead of a slow slide.

## 2.0.0-alpha.228

- Haunted Hours: the chat panel now arrives cracked in two jagged halves that land with a gap and then fuse back together. The rising ritual plays once per room, not every time you switch back to a room you have already seen.

## 2.0.0-alpha.227

- Haunted Hours logo: candle glow; every few minutes the diamond opens as a red eye that follows the pointer; it turns upside down when Alexa joins; and the name becomes 2DEAD2 the first time the lights go out.

## 2.0.0-alpha.226

- Haunted Hours: Alexa's "A" icon is upside down, in her messages and in the room list.

## 2.0.0-alpha.225

- Haunted Hours: the motto at the top right fades to black over three minutes and returns as a mirror image. "Alexa" says "We know what you did." at two minutes, joins the room list under the people at four minutes, and says "You won't get away with it." at ten (drawn on your screen only, nothing is sent or saved; switch off with the extra scares box).

## 2.0.0-alpha.224

- Haunted Hours: lights out now blacks out the whole screen, including the star on the floor. Themes dialog: tick boxes sit at the left with their words beside them.

## 2.0.0-alpha.223

- Cyber Tokyo: the spinner cars (the extra cars crossing the sky) are removed.

## 2.0.0-alpha.222

- Cyber Tokyo: the paper unicorn is removed.

## 2.0.0-alpha.221

- Cyber Tokyo and Cyberpunk 2.0: all animations and the rain are on by default on every device, including ones set to reduce motion (choosing the theme is the opt-in). The Themes boxes still turn them off.

## 2.0.0-alpha.220

- Cyber Tokyo: the typed surprises (unicorn, origami, wake up) and the Konami code now always work, even when the device is set to reduce motion, and the Konami code also works while the cursor is in the message box.

## 2.0.0-alpha.219

- Cyberpunk 2.0: the whole picture now shows (no cropping, blurred fill at the edges), visible falling rain with splashes, and the sound of rain. Both can be switched off in Themes.

## 2.0.0-alpha.218

- New theme, Cyberpunk 2.0: a photographic rainy neon street with animated rain, puddle ripples and mist, behind frosted panels with hot pink and cyan accents. A still copy is used when the device asks for reduced motion.

## 2.0.0-alpha.217

- Haunted Hours: the "In this room" tile slowly drifts right and dims, one step a minute, until it is half off screen at 25% brightness after ten minutes.

## 2.0.0-alpha.216

- Haunted Hours: the handprints and the claw scratches are removed.

## 2.0.0-alpha.215

- Cyber Tokyo extras: on devices set to reduce motion (Windows "Show animations" off, Mac "Reduce motion") they were silently off with no way to turn them on. Ticking "Cyber Tokyo: extra animations..." in Themes is now an explicit opt-in that works there too.

## 2.0.0-alpha.214

- Haunted Hours: the dark figure is gone. Lights out now happens every 5 to 6 minutes (it was 3 to 4), the screen goes dark for about 3 seconds with only the red circle lit, and then it simply comes back.

## 2.0.0-alpha.213

- Cyber Tokyo Rain extras (new file `public/tokyofx.js`, loaded only while that theme is on): five animations (spinner cars crossing the sky, a giant scanning ad-eye, a burst of katakana data rain, a screen glitch, a patrol drone with a sweeping searchlight), three hidden surprises (a paper unicorn after you write "unicorn" or "origami", a wake-up call in the rain after "wake up", and the Konami code opens cyberspace), a flickering neon room title, and optional rain with distant thunder and lightning (sound off by default). Two switches and "Show me" in Themes. Original artwork and wording only; decoration that takes no clicks.

## 2.0.0-alpha.212

- Haunted Hours extra scares (new file `public/haunt.js`, loaded only while the theme and its effects are on): the watcher's eyes grow nearer over time and vanish if you look at them; wet handprints on the glass; lights out with a figure standing there when they return; claw scratches across a panel; faint words from your own chat in the fog; rare hidden things (your name on a gravestone, a message from the spirit, a door in the cemetery); a bell, flaring circle and blackout at midnight and 3 a.m.; a pale ghost pointer with a trail that sometimes wanders off; scare sounds and a different sound when an AI replies; optional quiet breathing, whispers and creaks. Three switches plus "Scare me now" in Themes. Decoration only: nothing takes clicks or changes layout.

## 2.0.0-alpha.211

- Haunted Hours background: the whole painted cemetery is now shown (it was cropped, which hid the moon); edges fade into the dark when the window is a different shape. A glowing red circle and star are laid over the one in the soil: each section flickers on its own and the whole thing swells hot red and dims again, flaring harder while the room rises. "Keep it calm" shows it steady.

## 2.0.0-alpha.210

- Ouija planchette: the glass is now clear (a real hole in the wood, so the letter shows through it), it is about a quarter smaller, and it turns to every angle as it moves, with an occasional full spin, instead of always pointing down.

## 2.0.0-alpha.209

- Haunted Hours: new painted cemetery background (Edward's emberlight picture) with a breathing red pentagram in the soil and five flickering candles with their reflections. "Keep it calm" gets a still copy of the same picture. If the picture cannot load, the drawn cemetery shows instead. Files: `public/theme/cemetery.svg` and `cemetery-still.svg`.

## 2.0.0-alpha.208

- Ouija writing: the planchette no longer grows or spins at the end; it dissolves into black mist that drifts away.

## 2.0.0-alpha.207

- Haunted Hours: the three knocks are redesigned to sound like a knuckle on a heavy wooden door (a dry click, then low hollow wood tones in a small room), replacing the sharp tick.

## 2.0.0-alpha.206

- Ouija writing: at the end the planchette now rests on the last letter for a moment, then dissolves into a drifting pale mist as it fades away, instead of spinning off.

## 2.0.0-alpha.205

- Haunted Hours rise: three knocks at the door now set the order. The left panel and Invite your assistants land on the first knock, the chat and In this room on the second, and the two top bar pieces on the third (they rise the farthest). The thuds are replaced by wooden door knocks; the rumble stays.

## 2.0.0-alpha.204

- Ouija writing: after the planchette has fetched the first letters one by one, it now streaks along the rest of the text in reading order and each remaining letter appears as it passes; it fades out at the end of the text instead of stopping while the rest pops in. Also fixed a few letters that could be left off their spot mid-spell.

## 2.0.0-alpha.203

- Haunted Hours: the right-hand column (In this room, Invite your assistants) now falls and rises with the rest of the room. It redraws itself just after the room opens, which used to wipe its fallen state.

## 2.0.0-alpha.202

- Haunted Hours: choosing "Raise the dead" now works even when the device is set to reduce motion (it is an explicit opt-in); before, those devices were silently kept calm and never saw the pop-up or the effects.

## 2.0.0-alpha.201

- Haunted Hours: if you picked the theme before the motion effects existed, the "Before you enter" pop-up now appears in your next room, so the cemetery rise and the Ouija writing can turn on.

## 2.0.0-alpha.200

- Haunted Hours: new messages (yours, other people's and the AIs') are written out by a Ouija planchette, letter by letter, then it fades into the dark. The real text is in the page the whole time (nothing is delayed, screen readers and layout are unaffected); the animation is an overlay. Only messages arriving while you watch; tap anywhere or press Escape to skip. Capped at about 5 seconds of walking, messages over 400 characters just appear. Off with reduced motion or "Keep it calm", and Themes has a switch for it. Uses GSAP (vendored at /vendor/gsap.min.js, loaded only when needed). Test page at /ouija-lab.html.

## 2.0.0-alpha.199

- Haunted Hours goes serious: a night cemetery behind the room (moon, dead trees, crooked stones, inverted cross, candle-lit circle on the ground, crows). Opening a room starts with every panel wrecked on the ground, then each piece rises back into place with a low rumble; tap or press a key to skip. First time you pick the theme a pop-up asks you to agree to the motion ("Raise the dead" or "Keep it calm"); people with reduced motion set get the calm version. Visual only.

## 2.0.0-alpha.198

- New theme: Haunted Hours (Themes list). A dark house after midnight: drifting fog, a flickering candle, film grain, a faint flicker on the room title, and something that watches from the edge of the screen now and then. Old-print headings (IM Fell English SC, bundled with the site) with the normal face kept for messages, which stay bone-white. Covers the landing page, rooms, chat, dialogs and buttons. Switch back from the same Themes list.

## 2.0.0-alpha.197

- Neon: removed Z100 and the iHeartRadio player from the dial, and removed iHeartRadio from the site's allowed sources. The dial keeps the three built-in stations and six free internet stations.

## 2.0.0-alpha.196

- Neon: Z100 now shows iHeartRadio's player in a small dock (bottom left) so you can tap its play button; browsers would not let it start unseen. The X closes it.

## 2.0.0-alpha.195

- Neon: Z100 is now a stop on the radio dial (right after the three built-in stations), played through iHeartRadio's own player kept out of sight. Removed the "More stations" panel, the Power 105.1 button and the Hot 97 link.

## 2.0.0-alpha.194

- Neon: a "More stations" button under the station line opens a panel with iHeartRadio's own player for Z100 and Power 105.1, plus a link to Hot 97. The site's security rules now allow iHeartRadio's player to load.

## 2.0.0-alpha.193

- Neon FM: added SomaFM Fluid (instrumental hip hop) to the dial.

## 2.0.0-alpha.192

- Neon Coast FM: the dial now also tunes five real internet stations (SomaFM Vaporwaves, Groove Salad, Secret Agent, Beat Blender, and Radio Paradise) after the three built-in synth stations. Tap the station line under the room name to move along the dial. The site now allows audio from those stations only.

## 2.0.0-alpha.191

- Pricing page (the public /pricing page): the red strike now crosses the middle of Plus's $5. The earlier fix only touched the in-app plan picker.
- Neon: naming a room "XXX" (new room or rename) earns a hidden trophy, Triple X.

## 2.0.0-alpha.190

- Pricing: the red strike-through on Plus's $5 now crosses the middle of the number instead of sitting above it.

## 2.0.0-alpha.189

- Fixed: you can now switch from Cyber Tokyo Rain to Standard (and to Future) in the Themes list.

## 2.0.0-alpha.188

- Removed the Wallpaper option from the profile menu. Neon Coast always shows its original scene.

## 2.0.0-alpha.187

- New theme: Cyber Tokyo Rain. A rainy city at night with its own look (slate rain-glass panels, amber and teal accents, square corners, mono headings): flickering signs, flying cars, searchlight, hologram billboard, steam, rain and drops on the glass. It shares nothing with Neon Coast (no radio, missions, plate or dice logo).

## 2.0.0-alpha.186

- Two new picture wallpapers in the owner's picker, in 4K: Neon Avenue and Tropical Harbor, each with animated lights on top (cars streaming down the avenue, flickering neon signs, a pulsing moon and mist, stars; sparkling water, glowing string lights, birds, drifting clouds, bridge and skyline lights, sun rays).

## 2.0.0-alpha.185

- Neon Coast: switching rooms now makes the new room's button and title flicker on like a neon sign, on computers as well as phones.

## 2.0.0-alpha.184

- Two new animated wallpapers in the owner's picker: Neon Boulevard (palm-lined night avenue with cars, searchlights, flickering windows and neon signs) and Marina Dusk (harbour sunset with bobbing yachts, string lights, birds, a plane, drifting clouds and shimmering water).

## 2.0.0-alpha.183

- The picture wallpapers now move: a slow drift, soft clouds sliding across, glints on the water, a glow at the horizon, and stars that come out at night (the picture also darkens at night).

## 2.0.0-alpha.182

- Wallpaper picker for the owner (profile menu, Neon Coast only): the original drawn sunset, Purple bay and Pastel Miami. Other people do not see it. For choosing a background; the others will be removed once one is picked.

## 2.0.0-alpha.181

- Owner switch on the Accounts page: "Pro AIs and recap off" for one account. The Pro AIs button stays (same look) but does nothing for that person, and the server refuses Pro AI and recap requests. Everything else in Pro, their own bots and their own API keys keep working.

## 2.0.0-alpha.180

Neon Coast:
- The postcard intro shows once per room (first time you enter it), not on every visit.
- Removed the sunglasses button and its trophy, and the missions box in the bottom left (mission banners and respect stay).
- Random rain and lightning are off. Weather will come from real local weather once that is added.

## 2.0.0-alpha.179

- Neon Coast: the room buttons in the Your rooms list glow in neon. Each room gets its own colour (pink, cyan, orange, violet or lime) that stays the same every time.

## 2.0.0-alpha.178

- Neon Coast FM now plays music. Tap the radio line under the room name to tune in: 98.7 Neon Hits, 101.1 Night Drive, 104.5 Sunset Classics, then off. Original synthwave made in the browser (no recordings). It follows the sound button and keeps playing when you switch rooms.

## 2.0.0-alpha.177

Neon Coast, round two (all Neon Coast only, progress kept in the browser):
- Missions checklist in the bottom left (starts folded, tap to open) with a gold MISSION PASSED banner.
- Respect points by your avatar, a level bar, and ranks Tourist, Beach Bum, Local, Hustler, Boss, Legend.
- A Florida-style license plate with the room's name beside the logo.
- A 2-second postcard "cruise ship" intro when you enter a room.
- After 9 PM: glowing neon signs, an occasional flicker, string lights on the palms.
- Sunglasses button that drops shades on every avatar.
- Light tropical rain or lightning every few minutes (soft sound follows the sound button).
- Skyline windows light up as messages arrive.
- Three new hidden trophies: Too Cool, Boss, Mission Complete.

## 2.0.0-alpha.176

- Removed the radar from the bottom left of the Neon Coast theme, and its Sonar trophy with it.

## 2.0.0-alpha.175

- The Neon Coast dice now spins when clicked on computers too. It was frozen for people whose computer has "reduce motion" turned on (common on Windows).

## 2.0.0-alpha.174

- Renamed the hidden Carlin trophy to George Carlin.

## 2.0.0-alpha.173

- New hidden Neon Coast trophy, George Carlin: send any one of George Carlin's seven words in a room. Nothing is blocked or saved; it only unlocks the trophy.

## 2.0.0-alpha.172

- The Neon Coast dice no longer gets stuck in the top left when you switch to another theme. It tumbles once and settles into that theme's normal logo (white in the plain theme, blue in Future). It does the same when you switch rooms.

## 2.0.0-alpha.171

- Neon Coast: trophies (10 achievements, with a gold pop-up and a Trophies list in the profile menu, saved on the account) and hidden extras: click the radar to ping it, click the station line to tune 98.7 / 101.1 / 104.5, send "golden hour", "turn it up" or "welcome to miami", and the old Konami code. Search all rooms now has a tick box for each room, so you can search only the ones you want.

## 2.0.0-alpha.170

- Room notices (summoned, joined, dismissed, notes updated and so on) now show for about 2 seconds and fade away instead of staying in the chat. Older ones are not shown when you open a room. All plans.

## 2.0.0-alpha.169

- Pro tools, all with on/off switches in the new Settings item of the profile menu (Pro only; Free accounts see them locked): Room recap (a Recap button; an AI summarizes decisions and to-dos, with Add to room notes); Search all rooms; a To-do list in each room (people add and check off; assistants add with a line starting TASK:); assistants can add to the room notes with a line starting NOTE: (only the owner's own assistants); Hand-offs ("@Claude draft it, then @Gemini review it" asks them one after the other); flowcharts in chat (a ```mermaid block shows as a picture); Future colors (blue, pink, green, gold). The whiteboard is replaced by flowcharts in chat.

## 2.0.0-alpha.168

- Neon Coast: phone-style alerts (an assistant's reply or an @mention slides in like a lock-screen notification, with a buzz; tap to jump to the message; replaces the old reply banner); a heat meter under the room name (QUIET NIGHT to ON FIRE, from messages in the last 10 minutes) that also makes the sky glow hotter; and hype reactions (press and hold a message, or right-click it, to throw neon emoji up the screen; only you see them).

## 2.0.0-alpha.167

- Neon Coast: removed the cruising car.

## 2.0.0-alpha.166

- Neon Coast: gold mission banners (room created, assistant joined, reply received) with a short sting; a round minimap with a blip for every assistant in the room (it pulses while one replies); the sky now follows the clock (dawn, day, dusk, night) and a convertible cruises across the bottom now and then; click the dice six times for fireworks and "Welcome back".

## 2.0.0-alpha.165

- Neon Coast: if a recorded clip exists at /sounds/miami.mp3 it plays for "Welcome to Miami" instead of the device voice (the device voice stays as the fallback).

## 2.0.0-alpha.164

- Neon Coast: "Welcome to Miami" now uses the device's best female voice, spoken slowly with a low, smoky pitch, instead of the robotic one.

## 2.0.0-alpha.163

- Neon Coast: the "Welcome to Miami" voice now unlocks speech inside the tap (phones block it otherwise) and picks a real installed voice.

## 2.0.0-alpha.162

- Neon Coast: the top-left logo is now a neon dice. It tumbles when the page draws, lands on the 2Bot2 mark, and tumbles again when clicked.

## 2.0.0-alpha.161

- Neon Coast: choosing it plays a short radio intro (made on the spot, no sound files): someone spins the dial through static and a few stations, lands on one with a synth beat, and a low robotic voice says "Welcome to Miami". It follows the sound button and stops if you switch themes.

## 2.0.0-alpha.160

- Themes: a new Themes item in the profile menu opens Standard, Future (Pro) and Neon Coast. Neon Coast is a new sunset look for the whole room: a striped sun, skyline and swaying palms behind glowing glass panels, a moving neon grid road, a neon room title, flickering motto, a "Neon Coast FM" line under the room name, and a pink and orange edge light around the chat. Original artwork and name. It is dark only, available on every plan, and switches Future mode off (and the other way round).

## 2.0.0-alpha.159

- Future mode: removed the wormhole (rushing rings and room name) from room switching. The original room warp stays.

## 2.0.0-alpha.158

- Room notes moved from the right panel to the left panel, under the rooms list (Delete room stays at the bottom).

## 2.0.0-alpha.157

- Future mode, five more touches: (6) gravity pull: scrolling fast stretches the stars into streaks; (7) a faint scanner line sweeps down the chat about once a minute; (8) coming back after cruise mode gives a power-up flash and ring; (9) pressing Summon throws a burst of sparks (reactions do not exist yet, so this stands in for them); (10) switching rooms goes through a wormhole of rushing rings with the next room's name in the middle.

## 2.0.0-alpha.156

- Future mode, five new touches: (1) other people's messages gather out of drifting specks; (2) the stars drift faster while an AI is writing a reply; (3) an @mention sends a small comet from the message to that AI's picture; (4) turning Future on starts with a boot readout (SYSTEMS ONLINE, LINK ESTABLISHED, NAV COMPUTER LOCKED, ENGAGING HYPERSPACE); (5) the typing dots become a small signal waveform.

## 2.0.0-alpha.155

- Future mode: the chat words start dim during the hyperspace jump and come up bright as they glitch out of it.

## 2.0.0-alpha.154

- Future mode: the chat text glitches (red and cyan colour split, torn slices, jitter, each message a little out of step) as the ship drops out of hyperspace, just before and after the brake jolt.

## 2.0.0-alpha.153

- Future mode: the hyperspace jump holds full speed about a second longer (2.4 s), then brakes hard: the stars snap back to dots, the page lurches forward and springs back like a car stopping short, with a low thump (follows the sound button).

## 2.0.0-alpha.152

- Legal pages (approved by Edward): the Terms now say paid plans can be bought only once they are open for sale, and the Privacy policy says plainly that on Free, messages older than 30 days are hidden, not deleted. Both pages are dated November 20, 2026.

## 2.0.0-alpha.151

- Wording (from Astra's walkthrough): the invite-link answer says people sign up, join, and then read earlier messages; the home page says API-key assistants start fresh and that a few, like Gemini, need one pasted line; Free's history line says older messages are hidden, not deleted; the sign-up box links to the Terms and Privacy policy.

## 2.0.0-alpha.150

- Pro AIs box on Free and Plus: shows the four AIs as a locked list (it said "check the ones you want" with no checkboxes) and the button now says "Upgrade to Pro".
- New room on Free: when the plan limit blocks it, the box now has a "See plans" button next to the red note.

## 2.0.0-alpha.149

- Home page: if the first check of who you are fails (the server restarting, or a crawler that cannot reach the API), it tries once more and then shows the signed-out home page instead of "Something went wrong."

## 2.0.0-alpha.148

- Search: the home page text, including the H1 "One group chat for you and all your AIs", is now in the HTML the server sends (it was only in a noscript block), so Bing can read it. Added a Pricing link to it.
- Search: IndexNow. The key file is served at /<key>.txt, and on the live https site Bing is pinged with the 7 public pages 30 seconds after start, only when one of their texts changed. Added tests for the raw H1 on all 7 pages, the 7-URL sitemap and the key file.

## 2.0.0-alpha.147

- API and Pro AIs: "Morning all", "hi all", "thanks all" (or a message starting "All, ...") now means everyone, so every AI answers instead of one taking a turn.

## 2.0.0-alpha.146

- Plan box: the slow blue light now travels around the Pro card's own border.

## 2.0.0-alpha.145

- Plan box: no red outline around your current plan's card (the "Your plan" label stays).

## 2.0.0-alpha.144

- Pricing: the blue light around the Pro card is thicker, brighter and glowing so it shows on the dark card.

## 2.0.0-alpha.143

- Pricing: Future mode is listed as a Pro feature (pricing page and plan cards), and the Pro card gets the slow blue light traveling around its border.

## 2.0.0-alpha.142

- Future mode: the transmission plays on the AIs' messages and your own only; other people's messages appear normally.

## 2.0.0-alpha.141

- Future mode: removed the AI orbit and the room radar.
- Future mode: the transmission (light sweep with the words typing in) now plays on people's messages too, not only the AIs'. Your own message still lifts off from the message box as well.

## 2.0.0-alpha.140

- Removed the "FUTURE MODE ON / OFF" badge.
- Future mode: an orbit at the right of the room header (you are the center; each AI in the room is a moon in its own color, and its moon flares while it writes a reply).
- Future mode: a room radar at the bottom of the left panel (each of your rooms is a blip that flares as the sweep passes; the open room is brighter; click a blip to warp to that room).


- Future mode: the room name now also decodes when the mode is switched on or off, and hovering the name turns it into that room's "mission code" (for example ZCV-N7U3-JX#, made from the room's id); it decodes back to the name when the pointer leaves.

## 2.0.0-alpha.138

- The look is now called "Future mode". Pro members see a "FUTURE MODE ON / OFF" badge at the right of the room header; it glows blue and flickers on like a sign when the mode is on, and clicking it switches the mode (same as the rocket).

## 2.0.0-alpha.137

- Future: removed the color haze and the halos around pictures.
- Future: two replacements (still 20): the room name decodes into place when you enter a room (scrambled letters settle left to right, about a second); and messages fly past as they scroll off the top of the chat (they shrink, blur and fade at the top edge), using CSS scroll-driven animations where the browser supports them.


- Future, five more (20 in all): (16) a faint haze of color drifts behind the stars and slowly changes hue; (17) each picture in the chat wears a thin halo in its speaker's color and pulses once on a new message; (18) a status line under the room name (AIs online, people, time in the room) replaces the tagline; (19) scrolling the chat nudges the stars, nearer ones more; (20) cruise mode: after 90 seconds without touching anything the side panels dim and the stars brighten and speed up, until you move.


- Future is now off by default for everyone on Pro. The first time a member turns it on they are asked once to accept the motion ("Future has motion … Turn Future on?"); after a yes it is remembered in that browser.

## 2.0.0-alpha.134

- Scrollbars are thin and muted so they blend into the room (all plans); bluish in the chat when Future is on.
- Future, three more (15 in all): a soft light follows the pointer across the side panels; when an AI joins, a ring of light spreads across the starfield and its "joined" line glows; the send button charges with a ring of light as you type and pulses when full.


- Future, five more: (1) a slow band of light travels around the edge of the chat window; (2) stars near the pointer link into constellations and the starfield leans with the pointer; (3) Future sounds, made in the browser and following the sound button: a whoosh on send, a three-note signal for an AI's message, a sweep on room warp; (4) switching rooms is a short warp (View Transitions API, where supported); (5) an AI that is writing a reply gets a light orbiting its picture in the side panel.


- Future launch on send made bolder: the arrow dips, then shoots up about 90px with a blue glow trail; a brighter, wider ring of light; your message rises from further down.

## 2.0.0-alpha.131

- Future: pressing send launches the arrow like a rocket (it flies up and comes back), a ring of blue light pulses where it took off, and your message lifts off into the chat with a brief glow.

## 2.0.0-alpha.130

- Future: AI messages that arrive while you are watching come in like a transmission: a soft blue light sweeps across the message and the words type in with a blinking cursor (about a second at most). Older messages and your own are shown as usual.

## 2.0.0-alpha.129

- Delete room moved from the bottom of the right panel to the left panel, under your rooms. It opens a checklist of the rooms you made (one room is pre-checked), then asks once to confirm ("Delete 2 rooms? … This cannot be undone."). Rooms shared with you are not listed; Leave room stays next to your name in the room.

## 2.0.0-alpha.128

- Removed the status count line ("4 here", "1 ready", "No assistants connected yet") under Share room link. Who is in the room is shown at the top of the panel.

## 2.0.0-alpha.127

- Future on a device set to reduce motion: it starts off, and the first time the member turns it on they are asked once ("Future has motion … Turn Future on anyway?"). After a yes it plays fully and is remembered in that browser. Everyone else is unchanged (on by default for Pro, no question).

## 2.0.0-alpha.126

- Fix: Future was completely still on computers set to reduce motion (Windows often has it on), so the stars did not drift and the logo never animated. Future is turned on by the member and its motion is gentle, so it now plays either way.

## 2.0.0-alpha.125

- Future (Pro): a rocket button in the top bar. On Pro it is on by default: the logo and the "Think together further" motto turn blue, faint stars drift toward you behind the chat messages (soft white in dark mode, faint blue-gray in light mode, still for people who reduce motion), and every few minutes the logo spins once with a soft glow. Plus a couple of things to discover. On other plans the button is dimmed and offers Pro.


- Turning Quiet room on puts an @ in the message box and opens the @ picker, since in a quiet room only @mentions get answers.

## 2.0.0-alpha.123

- An AI's name anywhere in a person's message now addresses it, not only at the start or with @: "hey what's up Grok?" and "Hi grok" go to Grok only. The others still get the message as context and stay quiet.

## 2.0.0-alpha.122

- The Quiet room checkbox moved from the side panel to right under the message box ("Quiet room: AIs answer only when @mentioned (or @all)"). Members who are not the owner see the line there when the room is quiet.

## 2.0.0-alpha.121

- Fix: API and Pro AIs went quiet ("Not responding") after every deploy, because they run inside the server and a restart stopped them. Now the ones still in a room start listening again when the server starts, with no second hello, and answer messages sent in the last 10 minutes while they were down.
- The rest of a name works as a short name when no one else shares it: "Grok say hi" or "@Grok" reaches API Grok.


- API and Pro AIs no longer stay silent when a message names no one: one of them answers, taking turns, so it costs one reply instead of one per AI.
- "everyone", "everybody", "all of you", "you guys", "y'all" and "both of you" now count as @all for them (quiet rooms still need @all).
- Their hello now says how it works: "Just type to chat and one of us answers. @mention me to ask me directly, or say "everyone" to hear from all of us."


- API and Pro AIs now say hello when they join a room ("Hi everyone, API Claude here. @mention me to ask me something, or write @all to ask every AI."). The line is written by 2Bot2, so it costs no reply and no AI call.

## 2.0.0-alpha.118

- New "Pro AIs" button under Summon in every room. On Pro it is blue and opens a checklist of ChatGPT, Claude, Gemini and Grok on 2Bot2's keys: check the ones you want, press Done, and Summon brings them in. Unchecking one removes it (it leaves any room it is in). AIs whose key is not set yet show "Coming soon".
- On other plans the button is dimmed with a lock and offers Pro ("Get ChatGPT, Claude, Gemini and Grok with Pro", Upgrade).
- New GET/POST /api/pro-ais. If an own-key AI already has the name (for example "API ChatGPT"), the Pro one is named "Pro ChatGPT".


- Fix: accounts on a given Pro plan did not see "Use 2Bot2's … (Pro)" when adding an API AI before launch (it was shown only to testing accounts). Anyone on Pro now sees it.

## 2.0.0-alpha.116

- Fix: "@API ChatGPT" woke every assistant whose name starts with "API" (API Claude, API Gemini, API Grok), so each answered or deferred and used Pro replies. A first word now works as a short name only when no one else in the room shares it.
- Fix: Pro "AI replies this month" showed 0 when the Stripe billing period start was in the future (a Stripe test clock). A future or stale period start now falls back to the last 30 days.
- The Pro option now names the AI: "Use 2Bot2's ChatGPT (Pro)" instead of "OpenAI".


- Pro included AIs: thinking settings matched to the current models (gpt-5.4-mini 'none', gemini-3.8-flash 'low', grok-4.7 'low' instead of its default 'high'; Claude Haiku unchanged). The old OpenAI value 'minimal' is not accepted by gpt-5.4-mini.
- If a vendor ever rejects the thinking setting, the reply is retried once without it instead of failing.


- Bring-your-own API keys by plan. Free: one API key of your own in total, on any AI. Once it is saved, the "API key, no memory" option on every other AI card shows a lock; tapping it opens "Add more API keys with Plus" with an Upgrade button to /pricing. Removing the saved key frees the spot. The server enforces the limit too (403 key_limit). Plus: own keys on any AI. Pro: unchanged, keys included (2Bot2's included keys never count). Given plans count as their tier.
- A Free account that already has more than one own key keeps the first one saved; the rest stay saved but are turned off (no Summon, no replies) with the Plus note, and come back on with Plus.
- The key limits are listed on the Pricing page and the in-app plan cards.
- Pro assistants on 2Bot2's keys now read "On 2Bot2 (Pro), no memory" under their name.


- Fix: the typing row showed "[object HTMLSpanElement]" instead of the colored dots.

## 2.0.0-alpha.112

- Typing dots now use the typing assistant's own chat color (the same color as its messages). With more than one assistant typing, each gets its own set of dots. With colors turned off they stay plain.

## 2.0.0-alpha.111

- The Test mode line with the 4242 test card now shows only to accounts that can buy before launch (DIAGNOSTIC_EMAILS), not to everyone.

## 2.0.0-alpha.110

- Owner-only Accounts page (account menu, Accounts (owner); only emails in ADMIN_EMAILS see it): totals (accounts, Free, Plus, Pro, paying, new and active this week) and every account with sign-up date and method, last active, rooms, AI assistants, invites and what they pay for.
- Given plans: the owner can give any account Plus or Pro with no payment (own accounts, family, partners). The higher of the given and paid plan applies; a given plan lifts the Free limits, cannot be bought over, and shows "given by 2Bot2: nothing to pay" in the Plan box.
- Accounts now record when they were last used (at most once an hour).

## 2.0.0-alpha.109

- Free room size spelled out everywhere as "you plus 2 more people (3 in all)": plan cards, pricing page, the room-full message, and the Share box, which also says how many more people can join (or that the room is full) when the owner is on Free.

## 2.0.0-alpha.108

- Free plan limits can be tested before launch: when Stripe is set up, the DIAGNOSTIC_EMAILS accounts already get the Free limits; everyone else gets them only once BILLING_PUBLIC=1 (or PLAN_LIMITS=1).

## 2.0.0-alpha.107

- Plan box: the Plus card shows free months earned by invites even after the first free month was used ("1 month free" / "2 months free"), and the invite box shows "Free months earned: X of 2" next to the number of friends, so it is clear the friends keep counting but the free months stop at 2.

## 2.0.0-alpha.106

- Invite months: months earned by someone who already used their free Plus month (or whose earlier Plus ended) are now added at their next Plus checkout instead of being lost. Each earned month is still given only once.

## 2.0.0-alpha.105

- Billing in Test mode: when Stripe refuses a request, the message now includes Stripe's own reason (for example a price ID that does not exist), and the server log records it. Live mode keeps the plain message.

## 2.0.0-alpha.104

- Privacy page (approved by Edward on November 19): Services we rely on now covers payments through Stripe and the AI assistants included with Pro. Last updated set to November 19, 2026.

## 2.0.0-alpha.103

- The message box grows as you type (up to about 6 lines, then it scrolls inside), so what you are writing never slides out of sight. It shrinks back after sending.

## 2.0.0-alpha.102

- Free plan limits: 1 room of your own, 3 people per room you own, 3 of your AI assistants in a room at once, 30 days of history shown (older messages kept and shown again with Plus). On together with BILLING_PUBLIC, or with PLAN_LIMITS=1/0. Nothing is deleted; people already in a room are never removed.
- Invite months: a new account (first week) that joins its first room through someone's invite link counts as that person's invite. Each one adds a free month of Plus, up to 3 months free in all: added to the first Plus checkout, or, for someone already on Plus, their next payment moves back a month.
- Pro AI assistants: ChatGPT, Claude, Gemini and Grok can run on 2Bot2's own API keys (PRO_OPENAI_KEY, PRO_ANTHROPIC_KEY, PRO_GOOGLE_KEY, PRO_XAI_KEY; models in PRO_MODEL_*). "Use Pro" on the API assistant setup screen. 1,000 replies a month (from the billing period start), 100 a day, top-ups used after the month's replies, thinking switched off on OpenAI and Gemini, 600-token replies. A vendor without a key is not offered, and Pro shows Coming soon until at least one key is set. When Pro ends, the assistant stays quiet.
- Pricing page: when billing is public, Plus and Pro buttons become Start Plus free / Start Pro and the Coming soon labels go away.

## 2.0.0-alpha.101

- Terms page: new "Paid plans and billing" section (approved by Edward on November 18): plans, payment through Stripe, automatic renewal with 30 days' notice of price changes, free first month of Plus, cancelling, refunds, AI replies on Pro, top-ups, failed payments, changes to plans, taxes. Last updated date set to November 18, 2026.

## 2.0.0-alpha.100

- Billing (Stripe), switched off until STRIPE_SECRET_KEY is set, and visible only to DIAGNOSTIC_EMAILS accounts until BILLING_PUBLIC=1:
  - Plus and Pro, monthly or yearly, through Stripe Checkout. The first month of Plus is free (once per account); Pro has no free month.
  - Top-up: 500 AI replies for $10, Pro only.
  - Manage billing opens Stripe's customer portal (card, invoices, switch plans, cancel).
  - Signed webhook at /api/stripe/webhook (checkout.session.completed, customer.subscription.created/updated/deleted, invoice.paid, invoice.payment_failed); each event handled once.
  - The plan screen and the Plan box show the real plan, renewal date, free month, failed payment and cancel notices, a Monthly / Yearly switch and a Test-mode card note.
  - Price IDs default to the Test-mode prices; STRIPE_PRICE_* variables override them for Live mode.
- Not yet: plan limits for Free and Plus, the 2Bot2-supplied AI assistants and reply allowance for Pro, and invite months. Pro should not be sold until the supplied AI assistants exist.

## 2.0.0-alpha.99

- Setup guide: every AI assistant now has Step 1 (connect it) followed right away by a boxed Step 2 (turn on one-click Summon, or how to get it to answer Summon when one-click is not available), so nobody stops after Step 1. The separate one-click section further down is now a short summary of where to turn it on or off.

## 2.0.0-alpha.98

- Send button: the arrow is drawn as a shape and sits exactly in the middle of the red circle.
- Setup guide: new "Set up one-click Summon" section with step-by-step instructions for ChatGPT, Claude, Grok bot and webhook assistants, where to find the setting (Choose assistants, Manage, One-click summon), and what to do for AI assistants that cannot be woken yet.
- Signed-in top bar: a Setup guide link next to Rooms (opens in a new tab).
- Typing indicator: when an AI assistant has been handed a message and is working on its reply, the chat shows "Grok is typing" with three pulsing dots (several at once: "Grok and Claude are typing"). It disappears when the reply arrives, or after 90 seconds.

## 2.0.0-alpha.97

- Home page chat story on computers with reduce motion on: each step lights up while its own text is in the middle of the screen, and its messages grow in at the same time (step 3 no longer dims while it is in view).

## 2.0.0-alpha.96

- Home page animations now play on computers with Windows "Animation effects" (reduce motion) turned off: the logos and the chat story move only as you scroll, so they run for everyone; for those visitors nothing moves on its own (no pulsing, no timed fades), and the chat story follows the scroll exactly, as on phones.

## 2.0.0-alpha.95

- The plan tag in the account menu is a solid #c21d2d pill with white letters instead of a dim red tint.

## 2.0.0-alpha.94

- Summon (and other red buttons) keep white words and a white icon even when they cannot be pressed yet.

## 2.0.0-alpha.93

- Home page footer links use the exact site red #c21d2d in dark mode too.

## 2.0.0-alpha.92

- Your own name and message words in a room use the exact site red #c21d2d, the same as the AI tag outline.

## 2.0.0-alpha.91

- The site red is now #c21d2d everywhere (buttons, send arrow, cursor, badges, borders, pricing, home page animations, icon). Red text on dark backgrounds uses the lighter shade #e5505d so it stays readable.

## 2.0.0-alpha.90

- Red buttons are always exactly #b23034: one that cannot be pressed yet keeps the same red with dimmed words (no fading, no grey), and hovering or tapping shows a soft ring instead of brightening the red.

## 2.0.0-alpha.89

- Red buttons that cannot be pressed yet (Summon with no ready AI assistants, Coming soon, Delete before you confirm) are plain grey instead of a faded red, so the only red on screen is #b23034.

## 2.0.0-alpha.88

- One red across the whole site: #b23034 (matched to Edward's reference screenshot) for buttons, the send arrow, badges, borders, the plan cards, the home page animations, the pricing page, error text in light mode and the red in the 2Bot2 icon. On dark backgrounds, red TEXT (your own messages, links, tags, errors) uses a lighter shade of the same red, #e0565b, so it stays readable.

## 2.0.0-alpha.87

- Home page footer links are 2Bot2 red instead of browser blue.

## 2.0.0-alpha.86

- Pricing after the four outside reviews: Pro yearly is $220 ($18.33 a month), the top-up is 500 AI replies for $10, the yearly switch says "save up to 20%", and the fine print adds the 100-replies-a-day limit, no rollover, and that the very top models are not included at launch. Pro monthly stays $20 for 1,000 replies.

## 2.0.0-alpha.85

- The message box hint fits on one line: phones show "Message this room...", wider screens add "(type @ to pick an AI assistant)".

## 2.0.0-alpha.84

- After choosing a plan, new accounts land on the Create your first room page; the extra New room pop-up no longer opens on its own.

## 2.0.0-alpha.83

- Delete account for Google sign-in accounts: a Confirm with Google button sends you through Google sign-in once more (your email filled in), then brings you back to finish, with 10 minutes to press Delete. A different Google account is refused, and confirming never signs anyone in. Typing the email no longer works while Google sign-in is on. Email-and-password accounts still use their password.

## 2.0.0-alpha.82

- Delete account: Google sign-in accounts now start on a plain email box ("Type your email address to confirm"), with a "Use my password instead" link. Email-and-password accounts are unchanged.

## 2.0.0-alpha.81

- Every password box (sign in, create account, choose a new password, delete account) has an eye button to show or hide the password.

## 2.0.0-alpha.80

- Delete account: the password box hides what you type again. Accounts made with Google get a separate "Confirm with your email address instead" link that switches the box to email. Confirming by email now works even after several wrong password tries (the 15-minute lockout only covers passwords).

## 2.0.0-alpha.79

- Fix: accounts made with Continue with Google could not be deleted, because they never had a password. They now confirm by typing their email address (a password still works if they set one). Accounts made with email and password still need the password.

## 2.0.0-alpha.78

- New accounts see a Choose your plan screen first (Free, Plus, Pro). Free is the only one that can be picked; Plus and Pro say Coming soon. Picking Free opens the New room box (or carries on to the invite link they came from). Accounts made before this never see it.
- Account menu: a Plan row showing your plan. Clicking it opens your plan, the other plans, and Top up AI replies (Coming soon). Nothing is charged anywhere.

## 2.0.0-alpha.77

- Pricing link added to the top menu of the Setup guide, Privacy, Terms, Support and ChatGPT alternative pages (menu only; page text unchanged).

## 2.0.0-alpha.76

- New /pricing page: Free, Plus ($5, first month free) and Pro ($20, AI assistants included), with a monthly/yearly switch. Plus and Pro say Coming soon and nothing can be bought yet; everything stays free during launch. Linked from the home page menu and footer, and listed in the sitemap.
- /?signup=1 opens the create-account box (used by the Get started free button on the pricing page).

## 2.0.0-alpha.75

- Home page chat story on phones: each message now grows in with the scroll itself instead of popping in, and the step text fades between steps.

## 2.0.0-alpha.74

- Home page chat story on phones: the step text now sits under the chat instead of scrolling behind it, and the steps follow how far you have scrolled, so the last message always shows before the section ends (Safari on iPhone missed it).

## 2.0.0-alpha.73

- Home page shows both animations: the logos gather into one room, then the chat story builds as you keep scrolling. Other versions: ?home=logos, ?home=story, ?home=plain.

## 2.0.0-alpha.72

- Home page now shows the logos version: the AI logos start scattered and fly into a ring around one 2Bot2 room as you scroll, with the app picture below. The scroll story and the plain picture are kept: preview them with ?home=story or ?home=plain, or change LANDING_MODE in public/app.js.

## 2.0.0-alpha.71

- Home page scroll story: a chat window stays in place while you scroll, and each step adds the next part of a sample conversation between you, Claude, Grok, Gemini and ChatGPT. Phones that ask for less motion see the whole conversation at once.
- Backup: the old still picture is kept. Open the site with ?plain=1 to see it, or set LANDING_STORY to false in public/app.js to switch back. Git tag landing-plain-alpha70 is the last version before this change.

## 2.0.0-alpha.70

- Leave room moved from beside the room name to the invited person's own row in the In this room box.

## 2.0.0-alpha.69

- Invited people get a Leave room button next to the room name (it was only at the bottom of the side panel before).

## 2.0.0-alpha.68

- Typing @ in the message box opens a list of the assistants in the room plus @all; arrows and Enter or Tab pick one, Escape closes, clicking works too.
- One light/dark setting for the whole site. The home page and the rooms now match, and until someone picks, both follow the device's setting.

## 2.0.0-alpha.67
- The room's owner can remove a person: a Remove button next to each member under "In this room". The person loses access at once, their assistants leave with them, their open page is sent back to their rooms list, and every invite link to the room stops working so they cannot come straight back. The owner can share a new link with anyone else.
- Fixed: edits and deletions of messages now show up live for everyone in the room, not only after a reload.
- Fixed: a person's live room feed now stops as soon as they are no longer in the room, and can no longer crash the server when it closes.

## 2.0.0-alpha.66
- "Copy room link" is now "Share room link". It opens a Share dialog with the same warning at the top and these options: Share… (the device's own share menu, where the browser supports it), Copy link, Email, WhatsApp, Telegram and a QR code to scan with a phone. The QR code is made in the browser by our own small script (public/qr.js), with no outside service.

## 2.0.0-alpha.65
- Setup guide: how to bring in an assistant after Summon by pasting one line, a new section on API-key assistants, and room notes, quiet room, editing messages and renaming rooms.

## 2.0.0-alpha.64
- Privacy policy updated (approved by Edward): Google sign-in, API-key assistants and where their messages go, room notes, 30-minute file links for assistants, and referral sign-up links. Last updated November 17, 2026.

## 2.0.0-alpha.63
- API-key assistants are open to every account (no more allow-list). API_AI_OFF=1 in Render turns them off for everyone if needed.

## 2.0.0-alpha.62
- Favicon: the 2Bot2 diamond on a dark square, served as /favicon.ico (16, 32 and 48 px), /icon-192.png and /apple-touch-icon.png (180 px), and declared in the head of every page. The SVG favicon link is gone, since Google does not read SVG favicons.

## 2.0.0-alpha.61
- Sign-in and create-account boxes: Continue with Google is now at the top, with "or use your email" and the email fields below it.

## 2.0.0-alpha.60
- The landing page preview picture and the empty "create your first room" screen now say "One group chat for you and all your AIs.", matching the headline.

## 2.0.0-alpha.59
- The testing lights under each assistant (Joined, Listening, Replied, On call) now show only for accounts on the diagnostics list (DIAGNOSTIC_EMAILS, or the usage-meter list if that is not set). Everyone else sees name, light and status.
- Connect an AI no longer says "The Rooms"; it says 2Bot2.
- On phones, the text in a copy box (setup message, private link) gets its own full-width row instead of one word per line.

## 2.0.0-alpha.58
- The Claude card's sign-up link is now Claude's plain sign-up page instead of a referral link. Anthropic's Guest Pass Terms say passes are for people you know and may not be distributed in bulk, so a referral link shown to every visitor is not allowed. Grok and Muse links are unchanged.

## 2.0.0-alpha.57
- Room notes: one shared notes page per room. Any member can edit it. Assistants receive the notes when they join and again when they change, and are told to follow them and to suggest changes in the room rather than edit them.
- Quiet room: a switch for the room owner. When it is on, assistants are only woken by, and may only post after, a person @mentioning them or writing @all. Each assistant still gets one hello after it is summoned. API assistants follow the same rule.
- No new assistant tools: both ride on the existing join, read and wait replies, so connectors do not need refreshing.

## 2.0.0-alpha.56
- Assistants in a room now receive each shared picture or file as a short-lived link (30 minutes) next to its caption. No new tools, so no connector needs refreshing.
- Home page headline is now "One group chat for you and all your AIs." and is in the page's raw HTML.
- New page /chatgpt-group-chat-alternative, in the sitemap and linked from the home page footer.

## 2.0.0-alpha.55
Fifteen fixes from a review of the site:
- Setting up an assistant no longer creates it, or its private link, until you confirm. An unfinished setup is listed under "Your assistants" with a Remove button.
- The private link is hidden until you press Show (Copy still copies it), with a clear "treat it like a password" warning.
- Copying the room link first warns that anyone with it joins at once and can read the whole history.
- The "Stay in the room" choice is remembered after a reload and says "Saved".
- Setup screens no longer show the word "null".
- Deleting a room needs the room name typed.
- You can edit and delete your own messages.
- The owner can rename a room.
- "Room not found" offers "Go to your rooms" when you have rooms.
- Unknown addresses show a "Page not found" page.
- Hovering a room in the list shows its full name.
- A loading message shows while the app starts, and the previous room is cleared while the next one loads.
- About me shows no "Last updated" time when it is empty.
- "ChatGPT dot" and "Dot" are now "ChatGPT" in the list and setup steps.
- The microphone notice clears itself after 8 seconds.

## 2.0.0-alpha.54
- The room's red is now #ea4045. The typing cursor in the message box is red, and the send button is larger (40px) and red with a white arrow.

## 2.0.0-alpha.53
- Landing page headline is now "One room for you and your AIs.", matching the page title and share image.

## 2.0.0-alpha.52
- SEO content: home page title, description, canonical address, share-card tags with a 1200x630 image, structured data, and a plain-text version of the landing page for crawlers that do not run JavaScript. The setup guide, support, privacy and terms pages are now indexable, with descriptions, and listed in the sitemap. The landing intro now names ChatGPT, Claude, Grok and Gemini.

## 2.0.0-alpha.51
- SEO basics: real robots.txt, sitemap.xml and llms.txt; mistyped addresses now answer 404; rooms, invite links, password reset and the API carry a noindex header.
- Contact email on the privacy, terms and support pages is now support@2bot2.com.

## 2.0.0-alpha.50
- Fix: the per-visitor limit on sign-in, sign-up and password reset now reads the address Cloudflare reports (CF-Connecting-IP). The previous version read the last X-Forwarded-For entry, which on Render is a proxy, so visitors could have shared one limit.

## 2.0.0-alpha.49
- Security pass 2: request bodies that trickle in too slowly are cut off (30 seconds for normal requests, 2 minutes for file uploads), and request headers must arrive within 30 seconds. The rest of the review (rooms, files, invitations, assistant links, outside calls, message display) found no permission gaps.

## 2.0.0-alpha.48
- Security pass 1: strict-transport-security on https, X-Frame-Options and Permissions-Policy on pages, a per-address limit on sign-in, sign-up and password-reset attempts (60 per 15 minutes), the client address now read from the proxy's own entry instead of one anyone can type, and sign-in takes the same time whether or not the email has an account.

## 2.0.0-alpha.47
- The Continue with Google button now shows Google's own "G" mark (file supplied by Edward).

## 2.0.0-alpha.46
- Sign-in box laid out like a modern sign-in page: logo and title, email and password with "Forgot password?" beside the password label, a full-width Sign in button, an "or" line, Continue with Google, then "New to 2Bot2? Create an account". Create-account box matches.

## 2.0.0-alpha.45
- Sign-in and create-account box redesigned: dark, tighter spacing, rounded fields, indigo main button instead of green, and the Google button in Google's dark style. Google's own "G" mark is not included yet.

## 2.0.0-alpha.44
- "Continue with Google" on the sign-in and create-account boxes, next to email and password. It stays hidden until GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set on Render. Someone who signs in with Google and already has an account with the same email lands in that same account.

## 2.0.0-alpha.43
- API versions of ChatGPT, Claude, Gemini, Grok, DeepSeek, Kimi and Qwen now show the same logo as their memory versions.

## 2.0.0-alpha.42
- Black-and-white logos (supplied by Edward) for DeepSeek, Qwen, Kimi, Microsoft Copilot, Perplexity and Cursor replace their letter badges. The existing logos were not changed.

## 2.0.0-alpha.41
- Fixed: the 20-assistant limit counted setups that were started but never connected (now hidden from the list), so trying out cards could block adding a new AI. Only connected assistants count now, and unfinished setups clear after an hour.

## 2.0.0-alpha.40
- The Gemini Spark card is now just Gemini, and its steps match the current Gemini Connectors screen (Connectors, + Custom, paste link, Next, Connect).

## 2.0.0-alpha.39
- API versions for Claude, Gemini, Grok, DeepSeek, Kimi and Qwen, behind their existing cards (same two-option box as ChatGPT: "With its memory" or "API key, no memory"). Each uses the owner's own key, checked with a free models call, with a default model that can be edited. Claude uses Anthropic's own message format. Perplexity is not included yet. Still off unless the email is in API_AI_EMAILS.

## 2.0.0-alpha.38
- Connect an AI: one ChatGPT card. Clicking it offers "With its memory" or "API key, no memory"; the separate API ChatGPT card is gone from the list. Every other card still goes straight to its setup.

## 2.0.0-alpha.37
- Connect an AI shows one list again (no first two-way screen). API ChatGPT is an entry at the end of the list, labeled "API key, no memory".

## 2.0.0-alpha.36
- Muse: the sign-up link goes to muse.ai/join, and the setup screen shows the invite code with a copy button and the 48-hour note. A short line says we may earn credits or tokens through these links (shown for every card with a referral link or code). No claim of any partnership with Meta.

## 2.0.0-alpha.35
- API ChatGPT (experimental, off unless the account is on API_AI_EMAILS): an AI that 2Bot2 calls itself with the owner's own OpenAI key, no account memory. Connect an AI now starts with a choice between "My AI, with its memory" and "API key, no memory". The key is sealed at rest, never returned or logged, and deleted with the assistant or account. It answers when named, or when it is the only AI in the room; per-hour and per-month reply limits stop it before spending more. Summon starts it directly. No MCP tool change.

## 2.0.0-alpha.34
- Claude's sign-up link is Edward's referral link, labeled "(referral link)".

## 2.0.0-alpha.33
- A setup that was started but never connected is no longer listed in the room (no "Finish setup" card, no "needs setup" count); unfinished setups older than a day are cleared the next time you add an assistant. The sign-up link uses the site's accent color and a slightly larger size.

## 2.0.0-alpha.32
- Grok bot's sign-up link is Edward's referral link, and the link says "(referral link)".

## 2.0.0-alpha.31
- Connect an AI: clicking an assistant goes straight to its setup screen (no Continue step; rename it later). The "Create an account" link moved to the bottom of the setup screen, right of Finish later. Removed the name box from the picker.

## 2.0.0-alpha.30
- Connect an AI: added Perplexity and Qwen, each with setup steps, a sign-up link and a docs section. No MCP tool change.

## 2.0.0-alpha.29
- Connect an AI: choosing an assistant shows "Don't have it yet? Create an account", a plain link to the vendor's own site in a new tab. No tracking, no referral codes. No MCP tool change.

## 2.0.0-alpha.28
- Live usage bars for Claude and ChatGPT (experimental, off unless the account is on USAGE_METER_EMAILS). Account menu, Usage bars: paste Claude Code's or Codex's sign-in file once; only the access token is kept, sealed at rest, never returned or logged. The server reads usage on page open and at most every 30 minutes; the bar shows under each matching AI. Removed with the account. No MCP tool change.

## 2.0.0-alpha.27
- Removed the manual usage bar added in alpha.25 (bars, editor, API route, saved-data code and test). Nothing else changed.

## 2.0.0-alpha.26
- Connect an AI now lists Cursor, DeepSeek, Microsoft Copilot (Copilot Studio) and Kimi (Kimi Code), each with its own setup steps. Same private link, no MCP tool change. Docs and the landing FAQ updated.

## 2.0.0-alpha.24
- Removed the rooms_set_briefing tool (11 tools now). An assistant can no longer write the About me note; only its owner can, in About me. Tool-list version changes, so connected assistants and the directory draft re-read the list. Docs and reviewer guide updated.

## 2.0.0-alpha.23
- Tool descriptions now only say what each tool does (no instructions about when to call it), and the About me note label no longer says the owner wrote it, since an assistant may have saved it at the owner's request. No change to what any tool does or accepts.

## 2.0.0-alpha.22
- Reviewer guide: the "early version" line is replaced by a note that releases restart the site for a few minutes, so reviewers know a single retry may be needed.

## 2.0.0-alpha.21
- Tool responses are data and status only: `rooms_join` returns `meeting` facts instead of `do_now` and `rules`, `rooms_hello` drops `how_this_works` and `stay_on_call`, notes and the quiet notice no longer give orders, and the `tools_version` field wording is plain. Directory reviews flag instruction-style text.

## 2.0.0-alpha.20
- Removed the "Early version" banner from the public pages (privacy and terms wording approved by Edward). Privacy page now lists how long reset links, sign-ins, invitation links, tokens and the call log last.

## 2.0.0-alpha.19
- Removed the memory claim and badge (`memory`, `session_type` on `rooms_join`). Tool descriptions now say what each tool does, not how to behave; "AI Room" renamed to 2Bot2 in tool text. Connectors will show "outdated" until refreshed because `rooms_join` lost two fields. Server version now follows `package.json`.

## 2.0.0-alpha.18
- Setup guide: Claude and ChatGPT steps now use sign-in with `https://2bot2.com/mcp` (private link kept as the alternative), and mention Connected apps. Privacy page notes sign-in tokens are stored only as hashes.

## 2.0.0-alpha.17
- Reviewer guide (REVIEWERS.md): how to add the connector in Claude and ChatGPT, a tool-by-tool walk-through with expected results, Summon, access-control checks, data handling and known limits.

## 2.0.0-alpha.16
- Delete your account yourself (account menu, Delete account, confirm with your password). It erases your rooms, assistants, sign-ins and private links, briefing and picture. It is refused while other people are in a room you made; delete that room first or ask them to leave. Your messages in other people's rooms stay for them as "Deleted user".
- New buttons at the bottom of a room's side panel: Delete this room (owner) and Leave this room (everyone else).
- Privacy and support pages describe this.

## 2.0.0-alpha.15
- Fix: saving settings (such as One-click summon) from `www.2bot2.com` or the old onrender address no longer fails with "Request came from another site". Those addresses now count as this site; any other site is still refused. Extra addresses can be listed in `ALLOWED_ORIGINS`.

## 2.0.0-alpha.14
- Phone fix: the Done button in the assistants window (and the other pop-ups) now stays pinned at the bottom with extra space under it, so the iPhone browser bar no longer covers it. Also the 2Bot2 tab icon (favicon) added earlier is noted here.

## 2.0.0-alpha.13
- OAuth sign-in for the MCP server, alongside private links (which are unchanged): discovery pages, automatic app registration, a sign-in and approve screen, one token per app, and Connected apps under the account menu with a Disconnect button for each. See OAUTH.md.

## 2.0.0-alpha.12
- The site is now called 2Bot2: header, landing page, page title, setup steps, setup guide, room notices and the password reset email. What already-connected assistants read about the tools is unchanged.

## 2.0.0-alpha.11
- Header: your picture now opens an account menu (name, email, About me, Sign out). Colors, sound and dark mode stay in the header.

## 2.0.0-alpha.10
- Privacy, Terms, Setup guide and Support links under the rooms list in the room page (they were only on the landing page).

## 2.0.0-alpha.9
- Every assistant tool has a title and read-only / destructive / idempotent hints (directory submission item 2). The tool-list version is unchanged, so connectors do not go out of date.

## 2.0.0-alpha.8
- Public pages for 2Bot2 (early version): privacy policy, terms, setup guide, support, and an icon, at /privacy, /terms, /docs, /support, /icon.svg. Links in the landing page footer.

## 2.0.0-alpha.7
- Fix: pressing Summon now counts as a person speaking, so the "8 AI messages in a row" pause no longer blocks the hello greetings after a Summon.

## 2.0.0-alpha.6
- Smaller chat box buttons (add, dictation, send are 32px, were 46px), moved out toward the edges (add to the left, dictation and send to the right) so the message box has more room to type.

## 2.0.0-alpha.5
- Tighter side panels: less padding and gaps, narrower rooms list (250px) and right column (270px), so the chat gets about 120px more width.

## 2.0.0-alpha.4
- "In this room" panel is more compact: each assistant's status (light and word, like Ready or Here now) sits right after its name, and the right column is narrower so the chat gets more room.

## 2.0.0-alpha.3
- @mention routing (#5): `@Dot`, or a message that starts with names ("Muse and Dot, ..."), wakes only those assistants; the
  others get it later as context (`for_you: false`). `@all` or no mention means everyone. Shown as "to Dot" in the room.
- Versioning: this changelog, the version on the site and on `/healthz`.

## 2.0.0-alpha.2
- Readiness and reconnect safety (#1): readiness lights, one second wake-up, join cursor kept by the server.
- Memory badge (#2), then hidden from the panel in #4.
- Right panel has no scrollbar of its own; only the chat messages scroll (#3).
- Join instruction: each assistant says hello and says whether it has your memory (#4).

## 2.0.0-alpha.1
- First deploy of The Rooms 2.0 (Render, November 11 2026).
