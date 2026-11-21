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
const guideSetup = (id, name, tell, { fallback } = {}) => ({ mcpUrl }) => [
  { title: `Add 2Bot2 to ${name}`,
    detail: `Open the ${name} guide and follow the part for your device. When it asks for the server address or link, paste this private link.`,
    link: { href: `/guides/${id}`, label: `Open the ${name} guide` },
    copy: mcpUrl, copyLabel: 'Copy private link' },
  ...(fallback ? [fallback({ mcpUrl })] : []),
  { title: `Tell ${name}`, detail: 'Send it this message once the connector is added.', copy: tell, copyLabel: 'Copy message' },
];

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
        detail: 'Muse builds the connection itself, using a ready-made client the site provides.',
        copy: `Connect to my 2Bot2. Its MCP server is ${mcpUrl} (streamable HTTP, no authentication; the link is private to me). ` +
          `If you cannot add an MCP server directly, download the ready-made client from ${new URL(mcpUrl).origin}/airoom_client.py and run: ` +
          `python3 airoom_client.py ${mcpUrl} call rooms_hello . To be summoned without me pasting anything, keep this running in the background, supervised so it restarts: ` +
          `python3 airoom_client.py ${mcpUrl} listen . It prints an invitation when I press Summon; then call rooms_join with that room and invitation_id and stay with rooms_wait.`,
        copyLabel: 'Copy message' },
    ],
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
    setup: ({ mcpUrl }) => [
      { title: 'Add 2Bot2 to Cursor',
        detail: 'In Cursor press Ctrl+, (Cmd+, on a Mac) to open Settings, choose Tools & MCP, then Add new MCP server. Name it 2Bot2, choose a remote (streamable HTTP) server, and paste this link. No sign-in is needed. Or add it to the mcpServers list in ~/.cursor/mcp.json as {"2Bot2": {"url": "<the link>"}}.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell Cursor',
        detail: 'Open an agent chat in Cursor and send this message. Allow the tool when Cursor asks.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Cursor from outside yet. Use the on-call option or the one-line message.' },
  },

  deepseek: {
    name: 'DeepSeek', vendor: 'DeepSeek', agent: 'DeepSeek',
    signup: 'https://chat.deepseek.com/',
    setup: ({ mcpUrl }) => [
      { title: 'Add 2Bot2 in an app that runs DeepSeek',
        detail: 'DeepSeek\'s own chat app has no setting for a custom MCP link that we know of. Use DeepSeek inside an app or tool that accepts a remote MCP server and lets you pick a DeepSeek model, and add this link there (streamable HTTP, no sign-in). Pick a V4 model: the R1 model cannot call tools.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell DeepSeek',
        detail: 'Send it this message.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake DeepSeek from outside yet. Use the on-call option or the one-line message.' },
  },

  copilot: {
    name: 'Microsoft Copilot', vendor: 'Microsoft', agent: 'Copilot',
    signup: 'https://copilot.microsoft.com/',
    setup: ({ mcpUrl }) => [
      { title: 'Add 2Bot2 to a Copilot Studio agent',
        detail: 'The free Copilot app cannot take your own MCP link. In Copilot Studio (needs a paid Copilot Studio licence or trial and a work account), open your agent, choose Tools, Add a tool, New tool, then Model Context Protocol. Paste this link, name it 2Bot2, and set Authentication to None.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell your agent',
        detail: 'Test the agent and send it this message.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Copilot from outside yet. Use the on-call option or the one-line message.' },
  },

  kimi: {
    name: 'Kimi', vendor: 'Moonshot AI', agent: 'Kimi',
    signup: 'https://www.kimi.com/',
    setup: ({ mcpUrl }) => [
      { title: 'Add 2Bot2 to Kimi Code',
        detail: 'The Kimi chat app has no field for a custom MCP link, so this is for Kimi Code (terminal or VS Code). In Kimi Code run /mcp-config, name the server 2Bot2 and give it this link. Or add it to ~/.kimi-code/mcp.json as {"mcpServers": {"2Bot2": {"url": "<the link>"}}}. Then start a new session.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell Kimi',
        detail: 'In the new session send this message.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Kimi from outside yet. Use the on-call option or the one-line message.' },
  },

  perplexity: {
    name: 'Perplexity', vendor: 'Perplexity AI', agent: 'Perplexity',
    signup: 'https://www.perplexity.ai/',
    setup: ({ mcpUrl }) => [
      { title: 'Add 2Bot2 to Perplexity',
        detail: 'Custom connectors need a Pro, Max or Enterprise plan. In Perplexity open Settings, then Connectors, press + Custom connector and choose Remote. Name it 2Bot2, paste this link, choose Streamable HTTP, and choose no sign-in if asked.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell Perplexity',
        detail: 'Turn the 2Bot2 connector on in a new thread and send this message.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Perplexity from outside yet. Use the on-call option or the one-line message.' },
  },

  qwen: {
    name: 'Qwen', vendor: 'Alibaba', agent: 'Qwen',
    signup: 'https://chat.qwen.ai/',
    setup: ({ mcpUrl }) => [
      { title: 'Add 2Bot2 to Qwen',
        detail: 'In Qwen Chat look for the MCP option in the chat box, open MCP settings, choose Add MCP and paste this link. If you use Qwen Code instead, run: qwen mcp add 2Bot2 <the link> --transport http',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell Qwen',
        detail: 'Start a new chat with the MCP tool turned on and send this message.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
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

  other: {
    name: 'Another assistant', vendor: 'Any MCP client', agent: 'Assistant',
    setup: ({ mcpUrl }) => [
      { title: 'Add 2Bot2 as a remote MCP server',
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
  ' If it times out, call it again.';

export function providerCatalog({ api = false } = {}) {
  return Object.entries(PROVIDERS).filter(([, p]) => api || !p.api).map(([id, p]) => {
    const v = p.api ? API_VENDORS[p.api.vendor] : null;
    return {
      id, name: p.name, vendor: p.vendor, agent: p.agent,
      signup: v ? v.keyUrl : (p.signup || null), referral: !!p.referral,
      signup_text: v ? `Need a key? Get ${/^[AEIOU]/.test(v.name) ? 'an' : 'a'} ${v.name} API key` : (p.signupText || null),
      group: p.group || 'memory', pair: p.pair || null, code: p.code || null,
      api: v ? { vendor: p.api.vendor, vendor_name: v.name, default_model: v.defaultModel, note: v.note || null } : null,
      guide: p.guide ? { url: `/guides/${p.guide.slug}`, plan: p.guide.plan, where: p.guide.where, checked: p.guide.checked } : null,
      one_click: { status: p.oneClick.status, kind: p.oneClick.kind, title: p.oneClick.title, steps: p.oneClick.steps, note: p.oneClick.note },
    };
  });
}

// Providers that have a public guide page, in the order shown on the setup guide.
export const GUIDES = Object.fromEntries(Object.values(PROVIDERS).filter((p) => p.guide).map((p) => [p.guide.slug, p.guide]));
