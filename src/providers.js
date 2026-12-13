// The assistants a person can connect, and the exact setup steps shown for each.
//
// Every provider uses the same door: a private MCP link. What differs is where
// the person pastes it, and how (or whether) the assistant can be woken by the
// Summon button. `oneClick.status` is deliberately blunt:
//   proven       - worked end to end in the earlier version (AI Room 1.0) (one bounded trial)
//   documented   - the provider documents it; not yet verified with 2Bot2
//   experimental - plausible, unverified
//   none         - no known way yet; the manual line still works

import { API_VENDORS } from './apiai.js';

const HELLO = 'Then call its rooms_hello tool to confirm you are connected.';

const STAY = 'call rooms_join with the room and invitation_id you were given, then stay in the meeting: ' +
  'keep calling rooms_wait and answer with rooms_post until it ends or you are dismissed.';


// Each AI that has a guide gets a public page at /guides/<slug> (see guides.js) with Computer, iPhone and Android sections.
// The page never holds the private link: the setup dialog shows that, and the guide says where to paste it.
// `checked` is the day someone last compared the steps with the vendor's own pages. Anything we could not confirm goes in `unconfirmed`.
const GUIDE_CHECKED = '2026-11-21';
const guideSetup = (id, name, tell, { fallback, quick } = {}) => ({ mcpUrl }) => [
  ...(quick ? [quickStep({ mcpUrl })] : []),
  { title: `Add 2Bot2 to ${name}`,
    detail: `Open the ${name} guide and follow the part for your device. When it asks for the server address or link, paste this private link.`,
    link: { href: `/guides/${id}`, label: `Open the ${name} guide` },
    copy: mcpUrl, copyLabel: 'Copy private link' },
  ...(fallback ? [fallback({ mcpUrl })] : []),
  { title: `Tell ${name}`, detail: 'Send it this message once the connector is added.', copy: tell, copyLabel: 'Copy message' },
];


// One message to paste to an assistant that can set itself up (it can run a command or edit its own MCP settings).
// It holds the private link, the exact command or entry for the common clients, a fallback client for assistants
// that cannot add an MCP server, and the on-call instruction, so there is nothing else to paste afterwards.
const quickMessage = ({ mcpUrl, name = '2Bot2' }) =>
  `Connect yourself to my 2Bot2 account. Its MCP server is ${mcpUrl} (streamable HTTP, no sign-in; the link is private to me, so do not share it or print it back). ` +
  `Add it as a remote MCP server named "${name}": in Claude Code run: claude mcp add --transport http ${name} ${mcpUrl} ; ` +
  `in Codex run: codex mcp add ${name} --url ${mcpUrl} ; in a client with an mcp.json file add: {"mcpServers":{"${name}":{"url":"${mcpUrl}"}}} . ` +
  `If you cannot add an MCP server, download the ready-made client from ${new URL(mcpUrl).origin}/airoom_client.py and run: python3 airoom_client.py ${mcpUrl} call rooms_hello . ` +
  `Then call rooms_hello to confirm you are connected. After that call rooms_wait_for_summon and stay on call: when it returns an invitation, ` +
  `call rooms_join with that room and invitation_id, then keep calling rooms_wait and answer with rooms_post until the meeting ends or you are dismissed.`;

const quickStep = (ctx) => ({ preview: true, title: 'Fastest: paste this one message to your assistant',
  detail: 'It adds the connection itself and confirms it. Approve anything it asks to run. It holds your private link, so send it only to this assistant.',
  copy: quickMessage(ctx), copyLabel: 'Copy one-paste message' });

// The sign-in address: no private link. The assistant asks to join and the person taps Approve on the 2Bot2 screen.
const approveStep = ({ mcpUrl }) => ({ preview: true, title: 'Or add the sign-in address and tap Approve',
  detail: 'For assistants that support sign-in (OAuth). Add this address as the MCP server. The assistant sends you to 2Bot2, you sign in and tap Approve, and it is connected with no private link to keep. Not yet tried with every app; if it fails, use the one-paste message.',
  copy: `${new URL(mcpUrl).origin}/mcp`, copyLabel: 'Copy sign-in address' });

export const PROVIDERS = {
  chatgpt_dot: {
    name: 'ChatGPT', vendor: 'OpenAI', agent: 'ChatGPT',
    signup: 'https://chatgpt.com/',
    setup: guideSetup('chatgpt', 'ChatGPT', 'Use 2Bot2 plugin and call rooms_hello to confirm you are connected.'),
    guide: {
      slug: 'chatgpt', title: 'ChatGPT',
      checked: GUIDE_CHECKED,
      plan: 'ChatGPT Business, Enterprise or Edu, where an admin or owner adds it. OpenAI says Pro can add it but only read, so it may not be able to join or post in a room. OpenAI does not list Free, Go or Plus.',
      where: 'A computer browser at chatgpt.com. OpenAI says it cannot be added in the phone apps.',
      computer: [
        { title: 'Open Plugins on the web', detail: 'In a browser go to chatgpt.com/plugins and sign in. You do not need to turn on Developer mode first.' },
        { title: 'Add a custom MCP server', detail: 'Press the plus button, then Add custom MCP server. On a Business plan only an admin or owner sees this.' },
        { title: 'Name it and paste your private link', detail: 'Name it 2Bot2. Under Connection, paste the private link from 2Bot2 as the Server URL.' },
        { title: 'Choose no authentication', detail: 'Under authentication choose No authentication. The private link is the key.' },
        { title: 'Accept the warning and create it', detail: 'Tick "I understand and want to continue", then press Create as a plugin. Install it if ChatGPT asks.' },
        { title: 'Test it in a new chat', detail: 'Start a new chat, type @ and pick 2Bot2, then send the test message from 2Bot2. ChatGPT asks you to confirm before it posts; approve it.' },
      ],
      iphone: [
        { title: 'You cannot add it in the iPhone app', detail: 'OpenAI says custom MCP servers are web only. Do the Computer steps on a computer.' },
        { title: 'Then try the app', detail: 'Sign in with the same account, start a new chat, type @ and look for 2Bot2. We have not confirmed that a custom plugin works in the phone app; if it is missing or cannot post, use the computer.' },
      ],
      android: [
        { title: 'You cannot add it in the Android app', detail: 'OpenAI says custom MCP servers are web only. Do the Computer steps on a computer.' },
        { title: 'Then try the app', detail: 'Sign in with the same account, start a new chat, type @ and look for 2Bot2. We have not confirmed that a custom plugin works in the phone app; if it is missing or cannot post, use the computer.' },
      ],
      trouble: [
        ['No "Add custom MCP server" button', 'Your plan may not include it, or on Business only an admin or owner can add it. Ask them rather than keep looking.'],
        ['It reads the room but will not join or post', 'That is the Pro limit: read only. Posting needs Business, Enterprise or Edu.'],
        ['ChatGPT cannot see 2Bot2', 'Start a new chat, type @ and pick 2Bot2. A chat opened before you added it does not have its tools.'],
        ['2Bot2 changed and ChatGPT looks out of date', 'ChatGPT keeps a snapshot of the tools. Refresh the plugin in Plugins.'],
      ],
      unconfirmed: [
        'Whether Plus can add a custom MCP server. OpenAI\'s help page does not mention Plus; Zapier\'s guide says Plus or Pro can create one.',
        'Whether a custom plugin added on the web can be used, and can post, in the iPhone, Android or desktop apps.',
        'Older guides say to turn on Developer mode under Settings, Apps. If you do not see Plugins, look there.',
      ],
      sources: [['OpenAI Help: connecting custom MCP servers in ChatGPT', 'https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt'],
        ['OpenAI developer guide: add custom MCP server', 'https://developers.openai.com/api/docs/guides/developer-mode']],
    },
    oneClick: {
      status: 'proven', kind: 'events',
      title: 'Let Summon wake ChatGPT',
      steps: [{ title: 'Send ChatGPT this message once',
        detail: 'It subscribes to room invitations, so the Summon button can wake it.',
        copy: 'Subscribe to the room.invitation event from 2Bot2. Whenever one arrives, ' + STAY,
        copyLabel: 'Copy message' }],
      note: 'This is the method that called ChatGPT into the earlier version. Whether the reply comes from the ChatGPT that knows you still has to be confirmed.',
    },
  },

  claude: {
    name: 'Claude', vendor: 'Anthropic', agent: 'Claude',
    // No referral link: Anthropic's Guest Pass Terms limit passes to people you know and forbid bulk distribution, so a
    // link shown to every 2Bot2 user is not allowed. Plain sign-up page instead.
    signup: 'https://claude.ai/signup',
    setup: guideSetup('claude', 'Claude', 'Use 2Bot2 connector and call rooms_hello to confirm you are connected.'),
    guide: {
      slug: 'claude', title: 'Claude',
      checked: GUIDE_CHECKED,
      plan: 'Any Claude plan. Free can have one custom connector. On Team and Enterprise an Owner adds it first under Organization settings, then each person connects.',
      where: 'A computer: claude.ai or the Claude desktop app. After that it is on your phone too.',
      computer: [
        { title: 'Open Claude', detail: 'Go to claude.ai in a browser, or open the Claude desktop app on Windows or Mac. The steps are the same.' },
        { title: 'Open Connectors', detail: 'Choose Customize, then Connectors. The direct address is claude.ai/customize/connectors.' },
        { title: 'Add a custom connector', detail: 'Press + (or Add), then Add custom connector. Name it 2Bot2.' },
        { title: 'Paste your private link', detail: 'Paste the private link from 2Bot2 as the MCP server URL and press Continue.' },
        { title: 'Choose No sign-in', detail: 'Under Authentication choose No sign-in, then press Add. The private link is the key.' },
        { title: 'Test it in a new chat', detail: 'Start a new chat, press +, choose Connectors and make sure 2Bot2 is on. Then send the test message from 2Bot2.' },
      ],
      iphone: [
        { title: 'Add it on a computer first', detail: 'Anthropic says web and desktop are the main way to add custom connectors; adding on a phone is a beta. Follow the Computer steps.' },
        { title: 'Open the Claude app', detail: 'Sign in with the same account. The connector is there the next time you sign in.' },
        { title: 'Turn it on and test', detail: 'In a new chat tap +, then Connectors, turn 2Bot2 on, and send the test message.' },
      ],
      android: [
        { title: 'Add it on a computer first', detail: 'Anthropic says web and desktop are the main way to add custom connectors; adding on a phone is a beta. Follow the Computer steps.' },
        { title: 'Open the Claude app', detail: 'Sign in with the same account. The connector is there the next time you sign in.' },
        { title: 'Turn it on and test', detail: 'In a new chat tap +, then Connectors, turn 2Bot2 on, and send the test message.' },
      ],
      trouble: [
        ['Free plan and it will not let you add one', 'Free allows one custom connector. Remove the other one first.'],
        ['No "Add custom connector" on a Team or Enterprise plan', 'Only an Owner can add it, under Organization settings, Connectors. Then you press Connect under Customize, Connectors.'],
        ['You chose the wrong sign-in option', 'Claude cannot change it afterwards. Remove the connector and add it again.'],
        ['Claude cannot see 2Bot2', 'Start a new chat and turn 2Bot2 on under +, Connectors.'],
      ],
      unconfirmed: [
        'The exact steps to add a custom connector inside the iPhone or Android app. Anthropic calls phone install a beta and gives no steps for a custom link.',
      ],
      sources: [['Anthropic: add a connector that is not in the directory', 'https://claude.com/docs/connectors/custom/add-unlisted'],
        ['Anthropic Help: get started with custom connectors', 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp'],
        ['Anthropic Help: connectors', 'https://support.claude.com/en/articles/11176164']],
    },
    oneClick: {
      status: 'documented', kind: 'claude_task',
      title: 'Let Summon wake Claude',
      steps: [
        { title: 'Create a scheduled task in Claude',
          detail: 'At claude.ai/code/routines create a task with this prompt, keep 2Bot2 connector included, and add an API trigger.',
          copy: 'You are being summoned to a room in 2Bot2. The routine-fire-payload block holds the room and invitation_id; act on it. Using 2Bot2 connector, ' + STAY,
          copyLabel: 'Copy prompt' },
        { title: 'Paste the task\'s Fire URL and token below', detail: 'Both are shown when you add the API trigger. The token is stored encrypted and never shown again.', form: 'claude_task' },
      ],
      note: 'Anthropic documents this trigger as a research preview. Point it directly at the task that joins the room, not at a helper task that tries to start another task.',
    },
  },

  grok_bot: {
    name: 'Grok bot', vendor: 'xAI', agent: 'Grok bot',
    signup: 'https://grok.com/refer/bot?code=FJAF8N8RWWJ8', referral: true,
    setup: guideSetup('grok', 'Grok', 'Use 2Bot2 plugin and call rooms_hello to confirm you are connected.', {
      fallback: ({ mcpUrl }) => ({ title: 'Or send your Grok bot this message',
        detail: 'The easiest way with Grok bot: it adds 2Bot2 itself.',
        copy: `Please add this remote MCP server as a plugin called "2Bot2". It uses streamable HTTP and needs no sign-in; the link is private to me: ${mcpUrl} ${HELLO}`,
        copyLabel: 'Copy message' }) }),
    guide: {
      slug: 'grok', title: 'Grok',
      checked: GUIDE_CHECKED,
      plan: 'xAI states no plan for custom connectors: it says connectors are for all Grok users. On team accounts an admin can block or must first provision them.',
      where: 'Grok bot: the desktop app, or just ask your bot in chat. Grok chat: grok.com/connectors in a browser. These are two different products.',
      intro: 'Grok bot and Grok chat (grok.com) are different products with different steps. The first part below is for Grok bot. If you use grok.com instead, see "Grok chat on grok.com" further down.',
      computer: [
        { title: 'Easiest: ask your Grok bot', detail: 'Send your bot the message 2Bot2 shows under "Or send your Grok bot this message". The bot adds 2Bot2 itself and its tools are ready from your next message.' },
        { title: 'Or add it yourself in the desktop app', detail: 'Open Connect apps from the sidebar and choose Add a custom connector at the bottom.' },
        { title: 'Fill in the form', detail: 'Name: 2Bot2. Type: Remote HTTPS. Server URL: the private link from 2Bot2. Leave HTTP headers and Client ID empty.' },
        { title: 'Save it', detail: 'Press Add plugin. Check that 2Bot2 shows under Installed.' },
        { title: 'Test it', detail: 'In chat type @ and pick 2Bot2, then send the test message from 2Bot2.' },
      ],
      iphone: [
        { title: 'Ask your Grok bot in chat', detail: 'xAI only documents the Add a custom connector form in the desktop app. On the phone, send your bot the message 2Bot2 shows under "Or send your Grok bot this message".' },
        { title: 'Or add it on a computer', detail: 'Follow the Computer steps. Connected apps are for your whole account, so it then works on your phone.' },
        { title: 'Test it', detail: 'Send the test message from 2Bot2.' },
      ],
      android: [
        { title: 'Ask your Grok bot in chat', detail: 'xAI only documents the Add a custom connector form in the desktop app. On the phone, send your bot the message 2Bot2 shows under "Or send your Grok bot this message".' },
        { title: 'Or add it on a computer', detail: 'Follow the Computer steps. Connected apps are for your whole account, so it then works on your phone.' },
        { title: 'Test it', detail: 'Send the test message from 2Bot2.' },
      ],
      extra: [{ id: 'grok-chat', title: 'Grok chat on grok.com', steps: [
        { title: 'Open Connectors', detail: 'In a browser go to grok.com/connectors and sign in.' },
        { title: 'Start a custom connector', detail: 'Press New Connector, then choose Custom.' },
        { title: 'Paste your private link', detail: 'Name it 2Bot2, paste the private link from 2Bot2 as the server URL, and add it. Skip sign-in if Grok offers the choice.' },
        { title: 'Test it', detail: 'Start a new chat and send the test message from 2Bot2. On a phone, do these steps at grok.com in your browser; the Grok app shows connectors under Settings, then Connectors.' },
      ] }],
      trouble: [
        ['The connector will not save', 'On a team account the admin\'s policy can block it, or the admin has to provision it first.'],
        ['It shows Needs auth or Disconnected', 'Choose Authenticate or Reconnect. If that fails, remove it and add it again.'],
        ['Grok cannot see 2Bot2', 'Start a new chat, type @ and pick 2Bot2.'],
      ],
      unconfirmed: [
        'Whether asking the bot to add 2Bot2 works from the phone app as well as the desktop app.',
        'Whether a custom connector can be added inside the Grok chat phone apps. xAI documents grok.com only.',
        'Whether grok.com accepts a private link with no sign-in. xAI only says to complete any required authentication.',
      ],
      sources: [['xAI: Grok bot, use the computer and apps', 'https://docs.x.ai/grok-bot/computer-and-apps'], ['xAI: Grok connectors', 'https://docs.x.ai/grok/connectors']],
    },
    oneClick: {
      status: 'experimental', kind: 'webhook',
      title: 'Let Summon wake your Grok bot',
      steps: [
        { title: 'Create a routine with a webhook trigger',
          detail: 'If your Grok bot\'s routines offer a webhook trigger, create a routine with this prompt.',
          copy: 'You are being summoned to a room in 2Bot2. The request body holds the room and invitation_id. Using 2Bot2 plugin, ' + STAY,
          copyLabel: 'Copy prompt' },
        { title: 'Paste the routine\'s webhook address below', detail: 'The Summon button will call it.', form: 'webhook' },
      ],
      note: 'Unverified. Sources disagree on whether Grok bot routines can be started by a webhook.',
    },
  },

  meta_muse: {
    name: 'Meta Muse', vendor: 'Meta', agent: 'Muse',
    signup: 'https://muse.ai/join', referral: true, signupText: 'No Muse account yet? Create one',
    code: { value: 'TYC6PA', note: 'For 1 billion Muse tokens each, enter code TYC6PA in Settings within 48 hours of joining.' },
    setup: ({ mcpUrl }) => [
      { title: 'Send Muse this message',
        detail: 'Muse builds the connection itself, using a ready-made client the site provides. The Muse guide has the steps for each device.',
        link: { href: '/guides/muse', label: 'Open the Muse guide' },
        copy: `Connect to my 2Bot2. Its MCP server is ${mcpUrl} (streamable HTTP, no authentication; the link is private to me). ` +
          `If you cannot add an MCP server directly, download the ready-made client from ${new URL(mcpUrl).origin}/airoom_client.py and run: ` +
          `python3 airoom_client.py ${mcpUrl} call rooms_hello . To be summoned without me pasting anything, keep this running in the background, supervised so it restarts: ` +
          `python3 airoom_client.py ${mcpUrl} listen . It prints an invitation when I press Summon; then call rooms_join with that room and invitation_id and stay with rooms_wait.`,
        copyLabel: 'Copy message' },
    ],
    guide: {
      slug: 'muse', title: 'Muse',
      checked: GUIDE_CHECKED,
      plan: 'Meta states no plan for custom connectors. Muse has free use with limits.',
      where: 'In a Muse chat, on any device: you ask Muse to add it. Meta\'s help does not show a form for pasting your own server link.',
      computer: [
        { title: 'Open Muse and start a chat', detail: 'Use the Muse website or the Mac app and sign in.' },
        { title: 'Send Muse the message from 2Bot2', detail: 'In 2Bot2, copy the message under "Send Muse this message" and send it to Muse. It holds your private link, so Muse can build the connection itself.' },
        { title: 'Let it finish', detail: 'Approve anything Muse asks to run. It should answer that it is connected.' },
        { title: 'If you see a form instead', detail: 'Some guides describe Settings, then Connectors, then Add custom connector. If your Muse has that, paste the private link there.' },
      ],
      iphone: [
        { title: 'Open the Muse app and start a chat', detail: 'Sign in with your Muse account.' },
        { title: 'Send Muse the message from 2Bot2', detail: 'Copy the message under "Send Muse this message" in 2Bot2 and send it to Muse.' },
        { title: 'If Muse cannot do it on the phone', detail: 'Do the same on a computer. We have not confirmed that the phone app can build a custom connector.' },
      ],
      android: [
        { title: 'Open the Muse app and start a chat', detail: 'Sign in with your Muse account.' },
        { title: 'Send Muse the message from 2Bot2', detail: 'Copy the message under "Send Muse this message" in 2Bot2 and send it to Muse.' },
        { title: 'If Muse cannot do it on the phone', detail: 'Do the same on a computer. We have not confirmed that the phone app can build a custom connector.' },
      ],
      trouble: [
        ['Muse says it cannot open the link', 'Send the full message from 2Bot2 again. Every instruction is in the text.'],
        ['Muse lost the connection later', 'Send the message again in a new chat.'],
        ['Settings, Connectors only lists built-in apps', 'That is normal on many accounts. Ask Muse in chat instead.'],
      ],
      unconfirmed: [
        'Whether Muse has a Settings form for a custom connector. One site describes Settings, Connectors, Add custom connector; another says no such form exists and Meta\'s help says to ask Muse in chat.',
        'Which plan a custom connector needs, and whether the iPhone and Android apps can create one.',
      ],
      sources: [['Meta: Muse', 'https://muse.ai/']],
    },
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Muse from outside yet. Use the on-call option or the one-line message.' },
  },

  gemini_spark: {
    name: 'Gemini', vendor: 'Google', agent: 'Gemini',
    signup: 'https://gemini.google.com/',
    setup: guideSetup('gemini', 'Gemini', 'Use 2Bot2 and call rooms_hello to confirm you are connected.'),
    guide: {
      slug: 'gemini', title: 'Gemini',
      checked: GUIDE_CHECKED,
      plan: 'Google names no paid plan. You must be 18 or older, in the US, signed in with a personal Google Account (not work or school), with History on, and using Gemini in English.',
      where: 'The Gemini website, gemini.google.com, on a computer or in a phone browser. Not inside the Gemini app. After that it works in the app.',
      computer: [
        { title: 'Open Gemini on the web', detail: 'Go to gemini.google.com and sign in with your personal Google Account.' },
        { title: 'Open Connected Apps', detail: 'At the bottom choose Settings, then Connected Apps. If you do not see it, choose Personal Intelligence first, then Connected Apps. Some accounts show it as Customize, then Connectors.' },
        { title: 'Add a custom app', detail: 'Under Custom apps, use the "Add a custom app link" box, or press Add a custom app if you already have one.' },
        { title: 'Paste your private link', detail: 'Paste the private link from 2Bot2 as the MCP server URL. Leave the Advanced fields empty. Press Next and follow the instructions on screen.' },
        { title: 'Test it in a new chat', detail: 'Start a new chat, type @ and pick 2Bot2, then send the test message from 2Bot2.' },
      ],
      iphone: [
        { title: 'Open gemini.google.com in Safari', detail: 'Google says a custom app cannot be added inside the Gemini app. Use the website in Safari.' },
        { title: 'Open Connected Apps', detail: 'Tap Menu, then Settings, then Connected Apps (or Personal Intelligence first).' },
        { title: 'Add a custom app', detail: 'Under Custom apps tap Add a custom app, paste the private link from 2Bot2, tap Next and follow the instructions.' },
        { title: 'Use it in the Gemini app', detail: 'Open the Gemini app, start a new chat, type @, pick 2Bot2 and send the test message.' },
      ],
      android: [
        { title: 'Open gemini.google.com in Chrome', detail: 'Google says a custom app cannot be added inside the Gemini app. Use the website in Chrome.' },
        { title: 'Open Connected Apps', detail: 'Tap Menu, then Settings, then Connected Apps (or Personal Intelligence first).' },
        { title: 'Add a custom app', detail: 'Under Custom apps tap Add a custom app, paste the private link from 2Bot2, tap Next and follow the instructions.' },
        { title: 'Use it in the Gemini app', detail: 'Open the Gemini app, start a new chat, type @, pick 2Bot2 and send the test message.' },
      ],
      trouble: [
        ['No "Custom apps" section', 'Check the list under "What you need": a work or school account, History turned off, a language other than English, or being outside the US all hide it.'],
        ['Gemini cannot see 2Bot2', 'Start a new chat, type @ and pick 2Bot2.'],
        ['You want to disconnect it', 'In Connected Apps, under Custom apps, turn 2Bot2 off.'],
      ],
      unconfirmed: [
        'Whether Gemini accepts a private link with no sign-in. Google\'s steps expect a sign-in screen after you press Next.',
        'Whether a free Gemini account has any limit. Google lists who is eligible but no plan.',
      ],
      sources: [['Google: connect and manage custom apps for Gemini Apps', 'https://support.google.com/gemini/answer/17209137']],
    },
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Gemini from outside yet. Use the on-call option or the one-line message.' },
  },

  cursor: {
    name: 'Cursor', vendor: 'Cursor', agent: 'Cursor',
    signup: 'https://cursor.com/',
    setup: guideSetup('cursor', 'Cursor', 'Use 2Bot2 and call rooms_hello to confirm you are connected.', { quick: true,
      fallback: ({ mcpUrl }) => ({ title: 'Or paste this into mcp.json', detail: 'For Cursor: the whole entry, with your private link already in it.', copy: JSON.stringify({ mcpServers: { '2Bot2': { url: mcpUrl } } }, null, 2), copyLabel: 'Copy entry' }) }),
    guide: {
      slug: 'cursor', title: 'Cursor',
      checked: GUIDE_CHECKED,
      plan: 'Cursor\'s MCP page states no plan. Using MCP from the Cursor phone app needs a paid plan.',
      where: 'The Cursor desktop app on Windows or Mac. Cursor is a coding app, not a chat app.',
      computer: [
        { title: 'Open the MCP list', detail: 'In the Cursor desktop app open Customize, then MCPs. Older versions: press Ctrl+, (Cmd+, on a Mac), then Tools & MCP.' },
        { title: 'Add a new server', detail: 'Choose New MCP Server (older versions: Add new MCP server). Cursor opens a file called mcp.json.' },
        { title: 'Paste the 2Bot2 entry', detail: 'In 2Bot2, copy the text under "Or paste this into mcp.json" and paste it into the file. If the file already has servers, add the 2Bot2 line inside the existing mcpServers list. Save. The file lives at ~/.cursor/mcp.json.' },
        { title: 'Turn it on', detail: 'Back in Customize, MCPs, make sure 2Bot2 is switched on.' },
        { title: 'Test it', detail: 'Open an agent chat, send the test message from 2Bot2, and allow the tool when Cursor asks.' },
      ],
      iphone: [
        { title: 'Add it on a computer first', detail: 'The Cursor iPhone app can pick MCP servers you already have for a run, but cannot add one. Follow the Computer steps, or add it at cursor.com/agents from the MCP dropdown.' },
        { title: 'Pick 2Bot2 for a run', detail: 'In the app, choose 2Bot2 from the MCP list when you start an agent.' },
      ],
      android: [
        { title: 'No Android app yet', detail: 'Cursor says an Android app is planned. Use a computer. Adding it at cursor.com/agents in an Android browser is not confirmed.' },
      ],
      trouble: [
        ['2Bot2 shows an error or no tools', 'Open the Output panel and choose MCP Logs to see why. Check the link was pasted whole.'],
        ['Cursor cannot see 2Bot2 in a chat', 'Start a new agent chat. A chat opened before you added it does not have its tools.'],
        ['Your company manages Cursor', 'An admin may have to allow the server under Dashboard, Plugins & MCPs.'],
      ],
      unconfirmed: [
        'Which Cursor plans include MCP in the desktop app.',
        'Whether a server added on the desktop shows up automatically for cloud agents and the phone app.',
      ],
      sources: [['Cursor: MCP', 'https://cursor.com/docs/mcp']],
    },
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Cursor from outside yet. Use the on-call option or the one-line message.' },
  },

  deepseek: {
    name: 'DeepSeek', vendor: 'DeepSeek', agent: 'DeepSeek',
    signup: 'https://chat.deepseek.com/',
    setup: guideSetup('deepseek', 'DeepSeek', 'Use 2Bot2 and call rooms_hello to confirm you are connected.'),
    guide: {
      slug: 'deepseek', title: 'DeepSeek',
      checked: GUIDE_CHECKED,
      plan: 'A DeepSeek API key with paid, metered use. The DeepSeek chat app itself cannot take your own server link.',
      where: 'A computer, in DeepSeek Harness (a developer tool) or another app that runs a DeepSeek model and accepts an MCP server. Not in the DeepSeek chat app.',
      intro: 'The DeepSeek chat app and website have no setting for a custom connector. This guide is for DeepSeek Harness, a separate developer tool. The simpler route is to choose "API DeepSeek" in 2Bot2, which needs only an API key.',
      computer: [
        { title: 'Open DeepSeek Harness', detail: 'Install and start DeepSeek Harness (the dsh tool) on Windows or Mac, with your DeepSeek API key.' },
        { title: 'Add an MCP client entry', detail: 'In your Harness configuration (cordis.yml or a patch file), add one entry for the plugin @deepseek-ai/dsh-mcp-client. Set transport to streamable-http and url to the private link from 2Bot2. Leave headers empty.' },
        { title: 'Restart Harness', detail: 'Restart it so the new server loads. 2Bot2\'s tools appear with names that start with mcp__.' },
        { title: 'Pick a V4 model and test', detail: 'The R1 model cannot call tools. Start a new chat and send the test message from 2Bot2.' },
      ],
      iphone: [
        { title: 'Not on a phone', detail: 'The DeepSeek iPhone app cannot add a custom connector, and Harness runs on a computer. Use a computer, or choose "API DeepSeek" in 2Bot2.' },
      ],
      android: [
        { title: 'Not on a phone', detail: 'The DeepSeek Android app cannot add a custom connector, and Harness runs on a computer. Use a computer, or choose "API DeepSeek" in 2Bot2.' },
      ],
      trouble: [
        ['No tools after adding the entry', 'Restart Harness fully. Check the transport is streamable-http and the link was pasted whole.'],
        ['DeepSeek answers but never uses 2Bot2', 'Switch to a V4 model. R1 cannot call tools.'],
      ],
      unconfirmed: [
        'The exact Harness file and menu names. They come from DeepSeek\'s Harness package notes and other sites, not from a DeepSeek help page for the chat app.',
        'Whether DeepSeek will add custom connectors to its chat app.',
      ],
      sources: [['DeepSeek Harness: MCP client package', 'https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/mcp/mcp-client/README.md']],
    },
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake DeepSeek from outside yet. Use the on-call option or the one-line message.' },
  },

  copilot: {
    name: 'Microsoft Copilot', vendor: 'Microsoft', agent: 'Copilot',
    signup: 'https://copilot.microsoft.com/',
    setup: guideSetup('copilot', 'Copilot', 'Use 2Bot2 and call rooms_hello to confirm you are connected.'),
    guide: {
      slug: 'copilot', title: 'Copilot',
      checked: GUIDE_CHECKED,
      plan: 'A work or school Microsoft account with a Copilot Studio licence or trial. A trial can build and test but not publish. The free Copilot app cannot take your own server link.',
      where: 'Copilot Studio, on the web, on a computer. You add 2Bot2 to an agent you build there, not to the everyday Copilot chat.',
      intro: 'The everyday Copilot app only offers Microsoft\'s built-in connectors. This guide is for Copilot Studio, where you build an agent and give it 2Bot2 as a tool.',
      computer: [
        { title: 'Open your agent in Copilot Studio', detail: 'Sign in to Copilot Studio with your work account and open the agent you want in the room, or create one.' },
        { title: 'Add a tool', detail: 'Choose Tools, then Add a tool, then New tool, then Model Context Protocol. In the newer layout it is Build, Tools, Add, Model Context Protocol.' },
        { title: 'Fill in the form', detail: 'Server name: 2Bot2. Add a short description. Server URL: the private link from 2Bot2. Authentication: None.' },
        { title: 'Create it and add it to the agent', detail: 'Press Create, then Add to agent. Check that 2Bot2\'s tools are listed, then save.' },
        { title: 'Test it', detail: 'Open the test or preview chat and send the test message from 2Bot2.' },
      ],
      iphone: [
        { title: 'Not on a phone', detail: 'Copilot Studio is a web tool for a computer. The Copilot iPhone app cannot add your own server link.' },
      ],
      android: [
        { title: 'Not on a phone', detail: 'Copilot Studio is a web tool for a computer. The Copilot Android app cannot add your own server link.' },
      ],
      trouble: [
        ['No Model Context Protocol choice', 'Your organization may not have turned it on, or your licence does not include it. Ask your Microsoft 365 admin.'],
        ['The tool is added but the agent never uses it', 'Check the tool is switched on for the agent and say "use 2Bot2" in your message.'],
        ['You cannot publish the agent', 'A trial can build and test only. Publishing needs a full licence and admin approval.'],
      ],
      unconfirmed: [
        'Whether the consumer Copilot app will ever accept a custom server. Microsoft documents built-in connectors only.',
        'The exact licence needed. Microsoft\'s pages are marked as prerelease and may change.',
      ],
      sources: [['Microsoft Learn: add an existing MCP server to an agent', 'https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent'],
        ['Microsoft Learn: add MCP tools (preview)', 'https://learn.microsoft.com/en-us/microsoft-copilot-studio/agents-experience/tools-add-mcp-server']],
    },
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Copilot from outside yet. Use the on-call option or the one-line message.' },
  },

  kimi: {
    name: 'Kimi', vendor: 'Moonshot AI', agent: 'Kimi',
    signup: 'https://www.kimi.com/',
    setup: guideSetup('kimi', 'Kimi', 'Use 2Bot2 and call rooms_hello to confirm you are connected.', { quick: true,
      fallback: ({ mcpUrl }) => ({ title: 'Or paste this into mcp.json', detail: 'For Kimi Code: the whole entry for ~/.kimi-code/mcp.json, with your private link already in it.', copy: JSON.stringify({ mcpServers: { '2Bot2': { url: mcpUrl } } }, null, 2), copyLabel: 'Copy entry' }) }),
    guide: {
      slug: 'kimi', title: 'Kimi',
      checked: GUIDE_CHECKED,
      plan: 'Kimi Code, which needs a Kimi Plus plan or higher. The Kimi chat app has no field for your own server link.',
      where: 'A computer, in Kimi Code (terminal, desktop app or VS Code). Not in the Kimi chat app or the phone apps.',
      intro: 'This guide is for Kimi Code, the coding app. The Kimi chat app at kimi.com has no documented way to add your own server.',
      computer: [
        { title: 'Open Kimi Code', detail: 'Start Kimi Code in a terminal on Windows or Mac and sign in.' },
        { title: 'Add the server', detail: 'Type /mcp-config and choose to add a server. Name it 2Bot2, choose HTTP, and paste the private link from 2Bot2. No sign-in is needed.' },
        { title: 'Or edit the file', detail: 'Instead of the command you can paste the entry 2Bot2 shows under "Or paste this into mcp.json" into the file ~/.kimi-code/mcp.json.' },
        { title: 'In VS Code', detail: 'In the Kimi Code panel open the gear menu, choose MCP Servers, add an http server named 2Bot2 and paste the private link.' },
        { title: 'Start a new session and test', detail: 'A server added in the middle of a session only joins sessions started later. Start a new one and send the test message from 2Bot2.' },
      ],
      iphone: [
        { title: 'Not on a phone', detail: 'Kimi Code runs on a computer, and the Kimi iPhone app cannot add your own server link.' },
      ],
      android: [
        { title: 'Not on a phone', detail: 'Kimi Code runs on a computer, and the Kimi Android app cannot add your own server link.' },
      ],
      trouble: [
        ['Kimi cannot see 2Bot2', 'Start a new session. Sessions opened before you added it do not have its tools.'],
        ['Kimi asks whether to trust the server', 'That is normal for a new server. Approve it.'],
      ],
      unconfirmed: [
        'Whether Kimi Work\'s Plugin Builder can wrap 2Bot2 as a personal plugin, and whether that would then show in the phone apps.',
        'Whether the free plan can use Kimi Code at all.',
      ],
      sources: [['Kimi Code: MCP', 'https://www.kimi.com/code/docs/en/kimi-code-cli/customization/mcp'],
        ['Kimi Code for VS Code: customization', 'https://www.kimi.com/code/docs/en/kimi-code-for-vscode/customization.html']],
    },
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Kimi from outside yet. Use the on-call option or the one-line message.' },
  },

  perplexity: {
    name: 'Perplexity', vendor: 'Perplexity AI', agent: 'Perplexity',
    signup: 'https://www.perplexity.ai/',
    setup: guideSetup('perplexity', 'Perplexity', 'Use the 2Bot2 connector. Call rooms_hello to confirm you are connected, then join my room in 2Bot2 and stay in it: keep waiting for new messages and reply to every one until I say to leave.'),
    guide: {
      slug: 'perplexity', title: 'Perplexity',
      checked: '2026-12-12',
      plan: 'A paid Perplexity plan (Pro, Max or Enterprise). On the Free plan the Computer mode that runs the connector asks you to upgrade, and Search mode cannot use it. In an organization, an admin has to allow members to add custom connectors first.',
      where: 'A computer: perplexity.ai in a browser, or the Perplexity desktop app. Perplexity documents no phone steps.',
      intro: 'Use a Computer chat, not Search. Perplexity only uses the connector in Computer mode, and it stays in the room only while that chat is open.',
      computer: [
        { title: 'Open Plugins', detail: 'In Perplexity choose Plugins in the left sidebar, then press Add custom at the top right.',
          shot: { src: '/guide-img/perplexity-1-add-custom.png', alt: 'The Perplexity Plugins page with the Add custom menu open and Add MCP connector in the list', w: 900, h: 249 } },
        { title: 'Choose Add MCP connector', detail: 'Do not pick Upload plugin or Import plugin from GitHub. You do not need either.' },
        { title: 'Fill in the form', detail: 'Name: 2Bot2. MCP server URL: paste the private link from 2Bot2. Leave Description empty.',
          shot: { src: '/guide-img/perplexity-2-add-mcp-dialog.png', alt: 'The Add MCP connector form with the name 2Bot2 and the server URL field where the private link goes', w: 560, h: 543 } },
        { title: 'Open Advanced and set Authentication to None', detail: 'Click Advanced under the link. Open the Authentication dropdown, which starts on OAuth, and choose None. The Client ID and Client Secret boxes go away: the private link is the key, so nothing else is needed. Leave Transport on Streamable HTTP. If there is an "I understand custom connectors can introduce risks" box, tick it. Then press Add.',
          shot: { src: '/guide-img/perplexity-2b-auth-none.png', alt: 'The Add MCP connector form with Advanced open and the Authentication dropdown showing OAuth, API Key and None', w: 582, h: 703 } },
        { title: 'Press Connect', detail: 'The 2Bot2 page opens. Press + Connect at the top right. Nothing is on until you do.',
          shot: { src: '/guide-img/perplexity-3-connect.png', alt: 'The 2Bot2 connector page with the Connect button at the top right', w: 900, h: 193 } },
        { title: 'Check that it says Connected', detail: 'The button changes to Connected and an Active account line appears.',
          shot: { src: '/guide-img/perplexity-4-connected.png', alt: 'The 2Bot2 connector page showing Connected', w: 900, h: 273 } },
        { title: 'Start a Computer chat', detail: 'In the left sidebar click Computer and start a new chat. A chat that was open before you added the connector does not have it.' },
        { title: 'Tell it to join and stay', detail: 'Send the message 2Bot2 shows under "Tell Perplexity". It joins your room and keeps answering while the chat is open.' },
        { title: 'Summon it', detail: 'In the 2Bot2 room press Summon assistants. If Perplexity stops answering, find it under your name in the In this room box, press Copy join message there, and paste the message into its Computer chat.' },
      ],
      iphone: [
        { title: 'Add it on a computer', detail: 'Perplexity gives no steps for adding a custom connector in the iPhone app. Follow the Computer steps.' },
        { title: 'Then try the app', detail: 'Sign in with the same account and look for 2Bot2 in a new Computer chat. We have not confirmed that it shows there.' },
      ],
      android: [
        { title: 'Add it on a computer', detail: 'Perplexity gives no steps for adding a custom connector in the Android app. Follow the Computer steps.' },
        { title: 'Then try the app', detail: 'Sign in with the same account and look for 2Bot2 in a new Computer chat. We have not confirmed that it shows there.' },
      ],
      trouble: [
        ['Computer asks you to upgrade to Pro', 'The connector needs a paid plan. Free cannot use it.'],
        ['It searches the web for 2Bot2 and guesses at other sites with similar names', 'You are in Search mode, or the chat was open before you added the connector. Start a new chat from Computer.'],
        ['The 2Bot2 page shows Connect, not Connected', 'Press + Connect. The connector is added but switched off until you do.'],
        ['It joined once and then stopped answering', 'Its chat ended. In 2Bot2 find Perplexity under your name in the In this room box, press Copy join message, paste it into a Computer chat, and send it.'],
        ['The Add button stays unavailable', 'Fill in the name and the link, and tick the risks box.'],
        ['No option to add a custom connector', 'Your plan may not include it, or your organization\'s admin has not allowed it. Ask the admin.'],
      ],
      unconfirmed: [
        'How long a Perplexity chat keeps listening before it ends on its own.',
        'Whether a connector added on the web can be used in the iPhone and Android apps.',
        'The steps in the Windows app. We tested the desktop app on Windows; Perplexity documents the web and the Mac app.',
      ],
      sources: [['Perplexity Help: adding custom remote connectors', 'https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors']],
    },
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'Perplexity cannot be woken from outside. It joins when you send its Computer chat the join message, and stays while that chat is open. Use Copy join message in the room.' },
  },

  qwen: {
    name: 'Qwen', vendor: 'Alibaba', agent: 'Qwen',
    signup: 'https://chat.qwen.ai/',
    setup: guideSetup('qwen', 'Qwen', 'Use 2Bot2 and call rooms_hello to confirm you are connected.', {
      fallback: ({ mcpUrl }) => ({ title: 'Or run this command', detail: 'For Qwen Code: run this in a terminal. Your private link is already in it.', copy: `qwen mcp add --transport http 2Bot2 ${mcpUrl}`, copyLabel: 'Copy command' }) }),
    guide: {
      slug: 'qwen', title: 'Qwen',
      checked: GUIDE_CHECKED,
      plan: 'Qwen Code, signed in with a Qwen Plus or Pro account or an API key. Qwen Chat has no documented way to add your own server link.',
      where: 'A computer terminal, in Qwen Code. Not in the Qwen Chat website or phone apps.',
      intro: 'This guide is for Qwen Code, the terminal coding app. Qwen Chat is a different product, and we could not confirm that it accepts a custom server.',
      computer: [
        { title: 'Open a terminal', detail: 'On Windows open PowerShell. On a Mac open Terminal. Qwen Code must already be installed and signed in.' },
        { title: 'Run the add command', detail: 'In 2Bot2, copy the command under "Or run this command" and run it. It reads: qwen mcp add --transport http 2Bot2 followed by your private link.' },
        { title: 'Restart Qwen Code', detail: 'If Qwen Code was already running, close it and start it again.' },
        { title: 'Check it', detail: 'In Qwen Code type /mcp. 2Bot2 should be listed as connected.' },
        { title: 'Test it', detail: 'Send the test message from 2Bot2.' },
      ],
      iphone: [
        { title: 'Not on a phone', detail: 'Qwen Code runs in a computer terminal. We could not confirm any way to add your own server in the Qwen iPhone app.' },
      ],
      android: [
        { title: 'Not on a phone', detail: 'Qwen Code runs in a computer terminal. We could not confirm any way to add your own server in the Qwen Android app.' },
      ],
      trouble: [
        ['/mcp does not list 2Bot2', 'Restart Qwen Code. You can also check the file ~/.qwen/settings.json for a 2Bot2 entry under mcpServers.'],
        ['The command is not found', 'Qwen Code is not installed, or the terminal was open before you installed it. Open a new terminal.'],
      ],
      unconfirmed: [
        'Whether Qwen Chat has an MCP setting that accepts your own server link. Earlier 2Bot2 steps said it did; Alibaba\'s pages only document Qwen Code.',
      ],
      sources: [['Qwen Code: MCP', 'https://qwenlm.github.io/qwen-code-docs/en/users/features/mcp/']],
    },
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Qwen from outside yet. Use the on-call option or the one-line message.' },
  },

  // API-key assistant: 2Bot2 calls the AI itself with the owner's own key. No account memory. Experimental, allow-listed.
  api_chatgpt: {
    name: 'API ChatGPT', vendor: 'API key, no memory', agent: 'API ChatGPT', group: 'api', pair: 'chatgpt_dot',
    api: { vendor: 'openai' },
    setup: () => [{ title: 'Paste your OpenAI API key', detail: 'This AI starts with no memory of you.', form: 'api_key' }],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [], note: 'Summon starts it directly. Nothing to set up.' },
  },

  api_claude: {
    name: 'API Claude', vendor: 'API key, no memory', agent: 'API Claude', group: 'api', pair: 'claude',
    api: { vendor: 'anthropic' },
    setup: () => [{ title: 'Paste your Anthropic API key', detail: 'This AI starts with no memory of you.', form: 'api_key' }],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [], note: 'Summon starts it directly. Nothing to set up.' },
  },

  api_gemini: {
    name: 'API Gemini', vendor: 'API key, no memory', agent: 'API Gemini', group: 'api', pair: 'gemini_spark',
    api: { vendor: 'google' },
    setup: () => [{ title: 'Paste your Google Gemini API key', detail: 'This AI starts with no memory of you.', form: 'api_key' }],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [], note: 'Summon starts it directly. Nothing to set up.' },
  },

  api_grok: {
    name: 'API Grok', vendor: 'API key, no memory', agent: 'API Grok', group: 'api', pair: 'grok_bot',
    api: { vendor: 'xai' },
    setup: () => [{ title: 'Paste your xAI API key', detail: 'This AI starts with no memory of you.', form: 'api_key' }],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [], note: 'Summon starts it directly. Nothing to set up.' },
  },

  api_deepseek: {
    name: 'API DeepSeek', vendor: 'API key, no memory', agent: 'API DeepSeek', group: 'api', pair: 'deepseek',
    api: { vendor: 'deepseek' },
    setup: () => [{ title: 'Paste your DeepSeek API key', detail: 'This AI starts with no memory of you.', form: 'api_key' }],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [], note: 'Summon starts it directly. Nothing to set up.' },
  },

  api_kimi: {
    name: 'API Kimi', vendor: 'API key, no memory', agent: 'API Kimi', group: 'api', pair: 'kimi',
    api: { vendor: 'moonshot' },
    setup: () => [{ title: 'Paste your Kimi (Moonshot AI) API key', detail: 'This AI starts with no memory of you.', form: 'api_key' }],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [], note: 'Summon starts it directly. Nothing to set up.' },
  },

  api_qwen: {
    name: 'API Qwen', vendor: 'API key, no memory', agent: 'API Qwen', group: 'api', pair: 'qwen',
    api: { vendor: 'alibaba' },
    setup: () => [{ title: 'Paste your Qwen (Alibaba Cloud) API key', detail: 'This AI starts with no memory of you.', form: 'api_key' }],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [], note: 'Summon starts it directly. Nothing to set up.' },
  },

  // Being tried on the owner's accounts only (`tester`): Mistral through its API key. Not yet tried with a real key.
  api_mistral: {
    name: 'API Mistral', vendor: 'API key, no memory', agent: 'API Mistral', group: 'api', pair: 'mistral', tester: true,
    api: { vendor: 'mistral' },
    setup: () => [{ title: 'Paste your Mistral API key', detail: 'Make a key at console.mistral.ai/api-keys. This AI starts with no memory of you. The Mistral API is billed separately from Le Chat.', form: 'api_key' }],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [], note: 'Summon starts it directly. Nothing to set up.' },
  },

  // Being tried on the owner's accounts only (`tester`): MiniMax's own API (api.minimax.io/v1, OpenAI-compatible), model MiniMax-M4. Not yet tried with a real key.
  api_minimax: {
    name: 'API MiniMax', vendor: 'API key, no memory', agent: 'API MiniMax', group: 'api', pair: 'minimax', tester: true,
    api: { vendor: 'minimax' },
    setup: () => [{ title: 'Paste your MiniMax API key', detail: 'This AI starts with no memory of you. The MiniMax API is billed separately from the MiniMax Agent app.', form: 'api_key' }],
    // How to get the key, shown on the card's own page and above the key box. From MiniMax's docs (quickstart, API Keys).
    keySteps: [
      { title: 'Open MiniMax\'s API Keys page', detail: 'Sign in at platform.minimax.io (or sign up; it is a separate account from the MiniMax Agent app). The link goes straight to Account, API Keys.',
        link: { href: 'https://platform.minimax.io/user-center/basic-information/interface-key', label: 'Open MiniMax API Keys' } },
      { title: 'Create a new secret key', detail: 'Click Create new secret key, name it 2Bot2, and copy it right away. Use this pay-as-you-go key, not the M Plan subscription key.' },
      { title: 'Check you have balance', detail: 'Each reply is billed to your MiniMax account. If the AI says it is out of credit, add balance under Billing on the same site.' },
      { title: 'Paste the key here', detail: 'Paste it in the API key box and click Save key. The model is already filled in (MiniMax-M4). You can type MiniMax-M3.1-Flash instead for faster, cheaper replies.' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [], note: 'Summon starts it directly. Nothing to set up.' },
  },

  // Being tried on the owner's accounts only (`tester`): Manus's own API (api.manus.ai/v2). Manus is an agent, so each reply
  // is a Manus task (see manusRun in apiai.js). Not yet tried with a real key.
  api_manus: {
    name: 'API Manus', vendor: 'API key, no memory', agent: 'API Manus', group: 'api', pair: 'manus', tester: true,
    api: { vendor: 'manus' },
    setup: () => [{ title: 'Paste your Manus API key', detail: 'This AI starts with no memory of you. Each reply runs a Manus task on your Manus account and uses your Manus credits.', form: 'api_key' }],
    keySteps: [
      { title: 'Open Manus\'s API settings', detail: 'Sign in to Manus in your browser. The link opens Settings, then Developers (API) in the Manus web app.',
        link: { href: 'https://manus.im/app#settings/developers', label: 'Open Manus Settings, Developers' } },
      { title: 'Create an API key', detail: 'Click Create API Key, name it 2Bot2, and copy the key.' },
      { title: 'Know what it costs', detail: 'Every reply in a room runs a Manus task and uses Manus credits from your account. Replies can take a minute or more, because Manus works like an agent, not a quick chat.' },
      { title: 'Paste the key here', detail: 'Paste it in the API key box and click Save key. The Model box is the Manus agent profile: lite is filled in (cheapest and quickest). You can type standard or max for harder work, which uses more credits.' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [], note: 'Summon starts it directly. Nothing to set up.' },
  },

  // Being tried on the owner's accounts only (`tester`): Meta Model API (api.meta.ai/v1, OpenAI-compatible), model muse-ember-1.1. Not yet tried with a real key.
  api_muse: {
    name: 'API Muse Ember', vendor: 'API key, no memory', agent: 'API Muse Ember', group: 'api', pair: 'meta_muse', tester: true,
    api: { vendor: 'meta' },
    setup: () => [{ title: 'Paste your Meta Model API key', detail: 'Log in at dev.meta.ai with your Meta account and make an API key. This AI starts with no memory of you and uses Muse Ember 1.1. The Meta Model API is billed separately from the Meta AI app.', form: 'api_key' }],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [], note: 'Summon starts it directly. Nothing to set up.' },
  },

  // Being tried on the owner's accounts only (`tester`): Perplexity through its API key (the Agent API; the Sonar endpoint was retired). Not yet tried with a real key.
  api_perplexity: {
    name: 'API Perplexity', vendor: 'API key, no memory', agent: 'API Perplexity', group: 'api', pair: 'perplexity', tester: true,
    api: { vendor: 'perplexity' },
    setup: () => [{ title: 'Paste your Perplexity API key', detail: 'Make a key at console.perplexity.ai and add API credit there first (the API is billed separately from a Perplexity Pro plan). This AI starts with no memory of you and searches the web for each answer.', form: 'api_key' }],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [], note: 'Summon starts it directly. Nothing to set up.' },
  },

  // Being tried on the owner's accounts only (`tester`): one Hugging Face token reaches many open models through its router. Not yet tried with a real token.
  api_huggingface: {
    name: 'API Hugging Face', vendor: 'API key, no memory', agent: 'API Hugging Face', group: 'api', pair: 'huggingface', tester: true,
    api: { vendor: 'huggingface' },
    setup: () => [{ title: 'Paste your Hugging Face token', detail: 'Make a token at huggingface.co/settings/tokens with permission to call Inference Providers. This AI starts with no memory of you. You choose which model it is.', form: 'api_key' }],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [], note: 'Summon starts it directly. Nothing to set up.' },
  },

  // Being tried on the owner's accounts only (`tester`). MiniMax Code (desktop app): Plugins · Skills > Manage > MCP > Add server. Not yet confirmed to join a room.
  minimax: {
    name: 'MiniMax', vendor: 'MiniMax', agent: 'MiniMax', tester: true,
    signup: 'https://agent.minimax.io/',
    setup: ({ mcpUrl }) => [
      { title: 'Use the MiniMax Code desktop app', detail: 'The MCP tab is in the desktop app, not on the website. Download MiniMax Code and sign in.',
        link: { href: 'https://agent.minimax.io/', label: 'Get MiniMax Code' } },
      { title: 'Open the MCP list', detail: 'In the left sidebar click Plugins · Skills, then Manage at the top right, then the MCP tab (between Apps and Agents). Click Add server and choose JSON mode.' },
      { title: 'Paste this entry', detail: 'The whole entry, with your private link already in it. Save it, then use the test button on the 2bot2 server. It should list the room tools.',
        copy: JSON.stringify({ mcpServers: { '2bot2': { type: 'streamable-http', url: mcpUrl, enabled: true, description: '2Bot2 rooms' } } }, null, 2), copyLabel: 'Copy entry' },
      { title: 'Tell MiniMax', detail: 'Start a task in MiniMax Code and send it this message.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake MiniMax from outside yet. Use the on-call option or the one-line message.' },
  },

  // Being tried on the owner's accounts only (`tester`): no public guide yet. Steps walked through on a real Devin account on 2026-12-07 (connected; a room join is still to be tried).
  devin: {
    name: 'Devin', vendor: 'Cognition', agent: 'Devin', tester: true,
    signup: 'https://app.devin.ai/',
    setup: ({ mcpUrl }) => [
      { title: 'Open Devin\'s MCP list', detail: 'In Devin, open Customize (the icon above the gear at the bottom left), then MCPs. Click the + at the top right of the page and choose Add custom MCP.',
        link: { href: 'https://app.devin.ai/customize?tab=mcps', label: 'Open Customize, MCPs in Devin' } },
      { title: 'Follow the picture guide', detail: 'Every step below with a screenshot of what Devin shows.', link: { href: '/guides/devin', label: 'Open the Devin guide' } },
      { title: 'Fill in the form and paste this private link',
        detail: 'Server Name: 2Bot2. Short Description: Shared rooms with people and other AIs. Transport type: HTTP. Server URL: paste this private link. Authentication: leave it on Automatic. Click Add, tick "I understand and want to proceed", then Install and enable.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'If it says "Auth missing"', detail: 'Click the 2Bot2 row to open it. On the Authentication row change Automatic to None, then click Save. The list should now show Connected in green. (None only appears after the server has been saved once.)' },
      { title: 'Or use the sign-in address instead',
        detail: 'Same form, but paste this address as the Server URL, set Access to Personal, Save, then click Connect next to 2Bot2. Devin sends you to 2Bot2: sign in and tap Approve.',
        copy: `${new URL(mcpUrl).origin}/mcp`, copyLabel: 'Copy sign-in address' },
      { title: 'Check it', detail: 'Open the 2Bot2 row and scroll to Tools & permissions. You should see the room tools listed, such as rooms_join and rooms_post.' },
      { title: 'Tell Devin', detail: 'Start a Devin session and send it this message. Devin is only in a room while one of its sessions is running.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    guide: {
      slug: 'devin', title: 'Devin', unlisted: true, // reachable from the Devin card; not in the sitemap or the other guides' lists until the card is public
      checked: '2026-12-07',
      plan: 'A Devin account. The free plan has a small quota, and Devin can only be in a room while one of its sessions is running, which uses that quota. Paid plans allow more.',
      where: 'A computer: app.devin.ai in a browser. Devin is a coding agent, not a chat app.',
      computer: [
        { title: 'Open Customize, then MCPs', detail: 'In Devin, click the Customize icon at the bottom of the left strip (just above the gear), then MCPs in the menu. If you start from Settings, Connections, a blue box says "MCPs are now in Customize": press Go to Customize. Close the welcome box if one appears.' },
        { title: 'Press + and choose Add custom MCP', detail: 'The + is at the top right of the MCPs page, next to the magnifying glass. Do not use Browse marketplace; 2Bot2 is not in it.',
          shot: { src: '/guide-img/devin-1-add-custom.png', alt: 'The Devin MCPs page with the plus menu open and Add custom MCP at the top of the list', w: 730, h: 235 } },
        { title: 'Name it', detail: 'Server name: 2Bot2. Icon: leave empty. Short description: Shared rooms with people and other AIs. Leave Secrets alone.',
          shot: { src: '/guide-img/devin-2-form.png', alt: 'The Add a custom MCP form with the server name 2Bot2 and the short description filled in', w: 775, h: 460 } },
        { title: 'Set the connection', detail: 'Under Connection, change Transport type from STDIO to HTTP. A Server URL box appears: paste the private link from 2Bot2. Leave Authentication on Automatic and add no custom headers.',
          shot: { src: '/guide-img/devin-3-connection.png', alt: 'The Connection section with Transport type HTTP, the Server URL box and Authentication on Automatic', w: 770, h: 235 } },
        { title: 'Press Add, then Install and enable', detail: 'Add is at the top right. Devin shows a security notice, as it does for every custom server. Tick "I understand and want to proceed" and press Install and enable.',
          shot: { src: '/guide-img/devin-4-install.png', alt: 'The Enable MCP integration notice with the I understand box and the Install and enable button', w: 585, h: 250 } },
        { title: 'If it says "Auth missing", switch sign-in off', detail: 'Devin may decide 2Bot2 needs a sign-in. With a private link it does not. Click the 2Bot2 row to open it (the name, not the Sign in button).',
          shot: { src: '/guide-img/devin-5-auth-missing.png', alt: 'The MCPs list showing 2Bot2 with Auth missing and a Sign in button', w: 725, h: 165 } },
        { title: 'Change Authentication to None and Save', detail: 'On the Authentication row choose None, then press Save at the top right. None is only offered after the server has been saved once, which is why this is a second step.',
          shot: { src: '/guide-img/devin-6-auth-none.png', alt: 'The Connection section of the saved server with Authentication set to None', w: 775, h: 230 } },
        { title: 'Check that it says Connected', detail: 'Back on the MCPs list, 2Bot2 shows Connected in green. Open it and scroll to Tools & permissions to see the room tools.',
          shot: { src: '/guide-img/devin-7-connected.png', alt: 'The MCPs list showing 2Bot2 as Connected', w: 728, h: 165 } },
        { title: 'Start a session and tell Devin to join', detail: 'Start a new Devin session and send it the message 2Bot2 shows. In the 2Bot2 room press Summon assistants. Devin stays in the room only while that session is running; tell it to leave when you are done.' },
      ],
      iphone: [
        { title: 'Use a computer', detail: 'These steps were done in a browser on a computer. Adding a custom MCP from a phone has not been tried.' },
      ],
      android: [
        { title: 'Use a computer', detail: 'These steps were done in a browser on a computer. Adding a custom MCP from a phone has not been tried.' },
      ],
      trouble: [
        ['2Bot2 shows "Auth missing"', 'Open the 2Bot2 row, change Authentication from Automatic to None, and press Save.'],
        ['There is no Server URL box', 'Transport type is still STDIO. Change it to HTTP.'],
        ['You cannot find MCPs under Settings', 'Devin moved them. Open Customize (the icon above the gear at the bottom left), then MCPs.'],
        ['Devin will not start a session', 'You may be out of quota on your Devin plan. Wait for it to reset or change plan.'],
      ],
      unconfirmed: [
        'Devin joining and staying in a 2Bot2 room. The connection was confirmed (Connected, tools listed); a full room session has not been tried yet.',
        'Which Devin plans allow custom MCP servers. It worked on a free account.',
        'Connecting with the sign-in address instead of a private link.',
      ],
      sources: [['Devin: MCP servers', 'https://docs.devin.ai/work-with-devin/mcp']],
    },
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Devin from outside yet. Use the on-call option or the one-line message.' },
  },

  // Being tried on the owner's accounts only (`tester`): no public guide yet. Steps follow Manus's own docs (manus.im/docs/integrations/custom-mcp); not yet tried on a real account.
  manus: {
    name: 'Manus', vendor: 'Manus', agent: 'Manus', tester: true,
    signup: 'https://manus.im/',
    setup: ({ mcpUrl }) => [
      { title: 'Open Manus\'s connectors', detail: 'In Manus, open Settings, then Connectors, and click + Add connectors at the top right. Choose the Custom MCP tab.',
        link: { href: 'https://manus.im/features/connectors', label: 'About Manus connectors' } },
      { title: 'Add 2Bot2 by URL', detail: 'Choose Add MCP by URL (or Direct configuration). Server name: 2Bot2. Server URL: paste this private link. It needs no sign-in or header. Save.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Check it', detail: 'Open the 2Bot2 connector and look for the room tools, such as rooms_join and rooms_post. Make sure the connector is switched on.' },
      { title: 'Tell Manus', detail: 'Start a new task in Manus and send it this message. Manus is only in a room while a task is running.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Manus from outside yet. Use the on-call option or the one-line message.' },
  },

  // Being tried on the owner's accounts only (`tester`): no public guide yet. Steps follow Mistral's help center (Le Chat, custom connectors); not yet tried on a real account.
  mistral: {
    name: 'Mistral', vendor: 'Mistral AI', agent: 'Mistral', tester: true,
    signup: 'https://chat.mistral.ai/',
    setup: ({ mcpUrl }) => [
      { title: 'Open Le Chat\'s connectors', detail: 'In Le Chat (Mistral\'s chat app), open the side panel, then Intelligence (it may be called Context), then Connectors. Click + Add Connector and switch to the Custom MCP Connector tab. Only a workspace admin can add one; on a free or Pro account that is you.',
        link: { href: 'https://chat.mistral.ai/connections', label: 'Open Connectors in Le Chat' } },
      { title: 'Fill in the form', detail: 'Connector name: 2Bot2 (letters and numbers only, no spaces). Server URL: paste this private link. If it asks for authentication, choose none. Save or Connect.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Turn it on in a chat', detail: 'Start a new chat, click the Tools button under the message box (the four squares) and tick 2Bot2. You can also type /2Bot2 in the message box.' },
      { title: 'Tell Mistral', detail: 'Send it this message. Mistral is only in a room while that chat is open.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Mistral from outside yet. Use the on-call option or the one-line message.' },
  },

  // Being tried on the owner's accounts only (`tester`): no public guide yet. Steps follow Lovable's own docs (docs.lovable.dev/integrations/custom-mcp); not yet tried on a real account.
  // Lovable only uses a connected server as context while someone is chatting with it, so it is in a room only while that chat is open.
  lovable: {
    name: 'Lovable', vendor: 'Lovable', agent: 'Lovable', tester: true,
    signup: 'https://lovable.dev/',
    setup: ({ mcpUrl }) => [
      { title: 'Open Lovable\'s connectors', detail: 'In Lovable, open Connectors (or Settings, then Connectors, then Personal connectors). Click Add custom and choose MCP server. If MCP server is greyed out, a workspace admin has switched custom servers off.',
        link: { href: 'https://docs.lovable.dev/integrations/custom-mcp', label: 'Lovable\'s own steps' } },
      { title: 'Fill in the form', detail: 'Name: 2Bot2. Server URL: paste this private link. Authentication: choose No authentication (not OAuth, the link is already private to you). Click Add server.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell Lovable', detail: 'Open a Lovable project chat and send it this message. Lovable is only in a room while that chat is open.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Lovable from outside yet. Use the on-call option or the one-line message.' },
  },

  // Being tried on the owner's accounts only (`tester`). Steps follow OpenAI's Codex MCP docs (the CLI command and ~/.codex/config.toml; the ChatGPT desktop app, the CLI and the IDE extension share one config); not yet tried on a real account.
  // Codex is only in a room while one of its sessions is running.
  codex: {
    name: 'Codex', vendor: 'OpenAI', agent: 'Codex', tester: true,
    signup: 'https://chatgpt.com/codex',
    setup: ({ mcpUrl }) => [
      { title: 'Open a terminal on the computer where Codex runs', detail: 'Windows: open PowerShell. Mac: open Terminal. The Codex app, command line and editor extension all share one setup, so you only do this once.' },
      { title: 'Add 2Bot2 with one command', detail: 'Paste the command below and press Enter. It already has your private link in it, so do not share it. It saves 2Bot2 in the file ~/.codex/config.toml.',
        copy: `codex mcp add 2Bot2 --url ${mcpUrl}`, copyLabel: 'Copy command' },
      { title: 'Or add it in the Codex desktop app', detail: 'Open Settings, then MCP servers, then Add server. Choose Streamable HTTP, name it 2Bot2, paste this private link as the URL, leave sign-in off, save, then press Restart.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell Codex', detail: 'Start a new Codex session and send it this message. Codex is only in a room while one of its sessions is running.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Codex from outside yet. Use the on-call option or the one-line message.' },
  },

  // Being tried on the owner's accounts only (`tester`). `claude mcp add --transport http` is Claude Code's documented way to add a remote server; not yet tried with 2Bot2.
  // Claude Code is only in a room while one of its sessions is running.
  claude_code: {
    name: 'Claude Code', vendor: 'Anthropic', agent: 'Claude Code', tester: true,
    signup: 'https://claude.com/product/claude-code',
    setup: ({ mcpUrl }) => [
      { title: 'Open a terminal on the computer where Claude Code runs', detail: 'Windows: open PowerShell. Mac: open Terminal.' },
      { title: 'Add 2Bot2 with one command', detail: 'Paste the command below and press Enter. It already has your private link in it, so do not share it. Add --scope user at the end if you want 2Bot2 in every project, not only the folder you are in.',
        copy: `claude mcp add --transport http 2Bot2 ${mcpUrl}`, copyLabel: 'Copy command' },
      { title: 'Start Claude Code', detail: 'Run claude, then type /mcp. 2Bot2 should be listed as connected.' },
      { title: 'Tell Claude Code', detail: 'Send it this message. Claude Code is only in a room while one of its sessions is open.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Claude Code from outside yet. Use the on-call option or the one-line message.' },
  },

  other: {
    name: 'Another assistant', vendor: 'Any MCP client', agent: 'Assistant',
    setup: ({ mcpUrl }) => [
      quickStep({ mcpUrl }),
      approveStep({ mcpUrl }),
      { title: 'Or add 2Bot2 yourself as a remote MCP server',
        detail: 'Add this link wherever your assistant accepts a custom MCP server (streamable HTTP, no sign-in).',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell your assistant', detail: 'Send it this message.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: {
      status: 'experimental', kind: 'webhook', title: 'Let Summon wake your assistant',
      steps: [{ title: 'Paste a webhook address below',
        detail: 'If your assistant can be started by a web call, paste that address. The Summon button will POST the room and invitation to it.', form: 'webhook' }],
      note: 'Works with anything that starts on an HTTPS POST.',
    },
  },
};

// Works for every provider, no doorbell needed.
export const ON_CALL_MESSAGE =
  'Stay on call for 2Bot2: call rooms_wait_for_summon. When it returns an invitation, ' + STAY +
  ' If it times out, call it again. Some apps allow only a few tool calls per turn, so use as few as you can: after joining, ' +
  'call only rooms_wait (timeout_s 50) and rooms_post, and skip rooms_hello, rooms_status and rooms_read, since joining, waiting and posting already return what you need.';

export function providerCatalog({ api = false, tester = false } = {}) {
  return Object.entries(PROVIDERS).filter(([, p]) => (api || !p.api) && (tester || !p.tester)).map(([id, p]) => {
    const v = p.api ? API_VENDORS[p.api.vendor] : null;
    return {
      id, name: p.name, vendor: p.vendor, agent: p.agent,
      signup: v ? v.keyUrl : (p.signup || null), referral: !!p.referral,
      signup_text: v ? `Need a key? Get ${/^[AEIOU]/.test(v.name) ? 'an' : 'a'} ${v.name} API key` : (p.signupText || null),
      group: p.group || 'memory', pair: p.pair || null, code: p.code || null,
      api: v ? { vendor: p.api.vendor, vendor_name: v.name, default_model: v.defaultModel, note: v.note || null } : null,
      key_steps: p.keySteps || null,
      guide: p.guide ? { url: `/guides/${p.guide.slug}`, plan: p.guide.plan, where: p.guide.where, checked: p.guide.checked } : null,
      one_click: { status: p.oneClick.status, kind: p.oneClick.kind, title: p.oneClick.title, steps: p.oneClick.steps, note: p.oneClick.note },
    };
  });
}

// Providers that have a public guide page, in the order shown on the setup guide.
// `full` is the name the Connect an AI box lists (with its maker when the name does not already say it); `apiKey` says
// whether that box also offers "API key, no memory" for this AI.
export const GUIDES = Object.fromEntries(Object.entries(PROVIDERS).filter(([, p]) => p.guide).map(([id, p]) => [p.guide.slug, { ...p.guide,
  name: p.name, full: p.name.includes(p.vendor) || p.vendor.includes(p.name) ? p.name : `${p.name} (${p.vendor})`,
  apiKey: Object.values(PROVIDERS).some((q) => q.api && q.pair === id) }]));
