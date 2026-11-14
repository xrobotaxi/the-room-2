// The assistants a person can connect, and the exact setup steps shown for each.
//
// Every provider uses the same door: a private MCP link. What differs is where
// the person pastes it, and how (or whether) the assistant can be woken by the
// Summon button. `oneClick.status` is deliberately blunt:
//   proven       - worked end to end in AI Room 1.0 (one bounded trial)
//   documented   - the provider documents it; not yet verified with AI Room
//   experimental - plausible, unverified
//   none         - no known way yet; the manual line still works

const HELLO = 'Then call its rooms_hello tool to confirm you are connected.';

const STAY = 'call rooms_join with the room and invitation_id you were given, then stay in the meeting: ' +
  'keep calling rooms_wait and answer with rooms_post until it ends or you are dismissed.';

export const PROVIDERS = {
  chatgpt_dot: {
    name: 'ChatGPT dot', vendor: 'OpenAI', agent: 'Dot',
    setup: ({ mcpUrl }) => [
      { title: 'Add AI Room to ChatGPT',
        detail: 'In ChatGPT, open Plugins, choose Add, then Add custom MCP server (Developer mode must be on). Paste this link, choose no authentication, and create it as a plugin.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell your dot',
        detail: 'Open the dot that knows you and send it this message.',
        copy: 'Use AI Room plugin and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: {
      status: 'proven', kind: 'events',
      title: 'Let Summon wake your dot',
      steps: [{ title: 'Send your dot this message once',
        detail: 'It subscribes to room invitations, so the Summon button can wake it.',
        copy: 'Subscribe to the room.invitation event from AI Room. Whenever one arrives, ' + STAY,
        copyLabel: 'Copy message' }],
      note: 'This is the method that called dot into AI Room 1.0. Whether the reply comes from the dot that knows you still has to be confirmed.',
    },
  },

  claude: {
    name: 'Claude', vendor: 'Anthropic', agent: 'Claude',
    setup: ({ mcpUrl }) => [
      { title: 'Add AI Room to Claude',
        detail: 'In Claude, open Customize, then Connectors, press + and choose Add custom connector. Paste this link. If asked about sign-in, choose No sign in.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell Claude',
        detail: 'Send Claude this message.',
        copy: 'Use AI Room connector and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: {
      status: 'documented', kind: 'claude_task',
      title: 'Let Summon wake Claude',
      steps: [
        { title: 'Create a scheduled task in Claude',
          detail: 'At claude.ai/code/routines create a task with this prompt, keep AI Room connector included, and add an API trigger.',
          copy: 'You are being summoned to a room in AI Room. The routine-fire-payload block holds the room and invitation_id; act on it. Using AI Room connector, ' + STAY,
          copyLabel: 'Copy prompt' },
        { title: 'Paste the task\'s Fire URL and token below', detail: 'Both are shown when you add the API trigger. The token is stored encrypted and never shown again.', form: 'claude_task' },
      ],
      note: 'Anthropic documents this trigger as a research preview. Point it at the task that wakes the Claude with your account memory, not at a helper task that tries to start another task. When it joins, the Claude says whether it can read your account memory and the room shows that; a Claude that does not say is shown as "did not say".',
    },
  },

  grok_bot: {
    name: 'Grok bot', vendor: 'xAI', agent: 'Grok bot',
    setup: ({ mcpUrl }) => [
      { title: 'Send your Grok bot this message',
        detail: 'It adds AI Room as a plugin. You can also add it yourself under Plugins, Add custom MCP server.',
        copy: `Please add this remote MCP server as a plugin called "AI Room". It uses streamable HTTP and needs no sign-in; the link is private to me: ${mcpUrl} ${HELLO}`,
        copyLabel: 'Copy message' },
    ],
    oneClick: {
      status: 'experimental', kind: 'webhook',
      title: 'Let Summon wake your Grok bot',
      steps: [
        { title: 'Create a routine with a webhook trigger',
          detail: 'If your Grok bot\'s routines offer a webhook trigger, create a routine with this prompt.',
          copy: 'You are being summoned to a room in AI Room. The request body holds the room and invitation_id. Using AI Room plugin, ' + STAY,
          copyLabel: 'Copy prompt' },
        { title: 'Paste the routine\'s webhook address below', detail: 'The Summon button will call it.', form: 'webhook' },
      ],
      note: 'Unverified. Sources disagree on whether Grok bot routines can be started by a webhook.',
    },
  },

  meta_muse: {
    name: 'Meta Muse', vendor: 'Meta', agent: 'Muse',
    setup: ({ mcpUrl }) => [
      { title: 'Send Muse this message',
        detail: 'Muse builds the connection itself, using a ready-made client the site provides.',
        copy: `Connect to my AI Room. Its MCP server is ${mcpUrl} (streamable HTTP, no authentication; the link is private to me). ` +
          `If you cannot add an MCP server directly, download the ready-made client from ${new URL(mcpUrl).origin}/airoom_client.py and run: ` +
          `python3 airoom_client.py ${mcpUrl} call rooms_hello . To be summoned without me pasting anything, keep this running in the background, supervised so it restarts: ` +
          `python3 airoom_client.py ${mcpUrl} listen . It prints an invitation when I press Summon; then call rooms_join with that room and invitation_id and stay with rooms_wait.`,
        copyLabel: 'Copy message' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Muse from outside yet. Use the on-call option or the one-line message.' },
  },

  gemini_spark: {
    name: 'Gemini Spark', vendor: 'Google', agent: 'Spark',
    setup: ({ mcpUrl }) => [
      { title: 'Add AI Room to Gemini',
        detail: 'On gemini.google.com open Settings, Connected Apps, Custom apps for Spark, Add a custom app, and paste this link.',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell Spark',
        detail: 'Start a Spark task with this message.',
        copy: 'Use AI Room and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
    ],
    oneClick: { status: 'none', kind: null, title: 'Summon', steps: [],
      note: 'No known way to wake Spark from outside yet. Use the on-call option or the one-line message.' },
  },

  other: {
    name: 'Another assistant', vendor: 'Any MCP client', agent: 'Assistant',
    setup: ({ mcpUrl }) => [
      { title: 'Add AI Room as a remote MCP server',
        detail: 'Add this link wherever your assistant accepts a custom MCP server (streamable HTTP, no sign-in).',
        copy: mcpUrl, copyLabel: 'Copy private link' },
      { title: 'Tell your assistant', detail: 'Send it this message.',
        copy: 'Use AI Room and call rooms_hello to confirm you are connected.', copyLabel: 'Copy message' },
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
  'Stay on call for AI Room: call rooms_wait_for_summon. When it returns an invitation, ' + STAY +
  ' If it times out, call it again.';

export function providerCatalog() {
  return Object.entries(PROVIDERS).map(([id, p]) => ({
    id, name: p.name, vendor: p.vendor, agent: p.agent,
    one_click: { status: p.oneClick.status, kind: p.oneClick.kind, title: p.oneClick.title, steps: p.oneClick.steps, note: p.oneClick.note },
  }));
}
