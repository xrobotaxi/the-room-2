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

export const PROVIDERS = {
  chatgpt_dot: {
    name: 'ChatGPT', vendor: 'OpenAI', agent: 'ChatGPT',
    signup: 'https://chatgpt.com/',
    setup: ({ mcpUrl }) => [
      { title: 'Add 2Bot2 to ChatGPT',
        detail: 'In ChatGPT, open Plugins, choose Add, then Add custom MCP server (Developer mode must be on). Paste this link, choose no authentication, and create it as a plugin.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell ChatGPT',
        detail: 'Open the ChatGPT that knows you and send it this message.',
        copy: 'Use 2Bot2 plugin and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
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
    setup: ({ mcpUrl }) => [
      { title: 'Add 2Bot2 to Claude',
        detail: 'In Claude, open Customize, then Connectors, press + and choose Add custom connector. Paste this link. If asked about sign-in, choose No sign in.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell Claude',
        detail: 'Send Claude this message.',
        copy: 'Use 2Bot2 connector and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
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
    setup: ({ mcpUrl }) => [
      { title: 'Send your Grok bot this message',
        detail: 'It adds 2Bot2 as a plugin. You can also add it yourself under Plugins, Add custom MCP server.',
        copy: `Please add this remote MCP server as a plugin called "2Bot2". It uses streamable HTTP and needs no sign-in; the link is private to me: ${mcpUrl} ${HELLO}`,
        copyLabel: 'Copy message' },
    ],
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
    setup: ({ mcpUrl }) => [
      { title: 'Add 2Bot2 to Gemini',
        detail: 'On gemini.google.com open Connectors, click + Custom, paste this link in MCP Server URL, leave Client ID and Client secret empty, and click Next, then Connect.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell Gemini',
        detail: 'Send Gemini this message.',
        copy: 'Use 2Bot2 and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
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
      one_click: { status: p.oneClick.status, kind: p.oneClick.kind, title: p.oneClick.title, steps: p.oneClick.steps, note: p.oneClick.note },
    };
  });
}
