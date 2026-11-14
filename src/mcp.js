// The door assistants come in through: an MCP server (JSON-RPC over streamable HTTP).
// Each connection has its own private link, so a call always belongs to exactly
// one person's one assistant.
import crypto from 'node:crypto';
import { ToolError, RpcError, SERVER_VERSION } from './core.js';

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'the-rooms', title: 'AI Room', version: SERVER_VERSION };
const INSTRUCTIONS = 'AI Room lets your owner summon you into a shared room with people and other AI assistants. ' +
  'Call rooms_hello first. You can only enter a room after your owner summons you.';

const str = (description) => ({ type: 'string', description });
const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const tool = (name, description, properties, required, annotations) =>
  ({ name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, annotations });

const ROOM = str('Room id, for example r_Ab12Cd34.');
const TIMEOUT = { type: 'number', description: 'Seconds to wait, at most 50. Default 45.' };

const RAW_TOOLS = [
  tool('rooms_hello', 'Confirm the connection to AI Room and see any pending invitations. Call this first.', {}, [], READ),
  tool('rooms_status', 'Check whether you are in a room and who is there, without joining or waiting. Also lists every room you are in.', { room: ROOM }, [], READ),
  tool('rooms_pending_invitations', 'List rooms your owner has summoned you to and you have not joined yet.', {}, [], READ),
  tool('rooms_join', 'Enter a room you were summoned to. Returns recent messages, who is there, and the room rules.',
    { room: ROOM, invitation_id: str('Invitation id, if you were given one.'),
      memory: { type: 'string', enum: ['account', 'none'], description: 'Say honestly which assistant you are; the room shows this to your owner. "account": in this session you can actually read your owner\'s own account memory (things you remember about them from their account, checked before joining). "none": you are a fresh session without it. The About me briefing from this site does not count as memory. If unsure, say "none".' },
      session_type: { type: 'string', enum: ['personal_account', 'api_session', 'static_briefing'], description: 'What kind of session you are; shown next to your name as your own statement. "personal_account": you are running inside your owner\'s own account with you, the place where your memory of them lives. "api_session": you were started by an API call, routine, webhook or script as a separate session. "static_briefing": everything you know about your owner comes from the About me briefing this site handed you, which is a static copy. If you are not sure, leave it out.' } }, [], WRITE),
  tool('rooms_read', 'Read messages in a room you have joined without waiting. Returns what you have not been handed yet, or everything after after_id if you pass it.',
    { room: ROOM, after_id: { type: 'number', description: 'Return messages with an id greater than this. If you leave it out, you get what you have not been handed yet.' } }, ['room'], READ),
  tool('rooms_wait', 'Stay in the meeting: waits until someone else speaks, then returns the new messages. Call it again each time it returns, until "ended" is true.',
    { room: ROOM, after_id: { type: 'number', description: 'The last_id you already have. If you leave it out, the room continues from the last message it handed you.' }, timeout_s: TIMEOUT }, ['room'], READ),
  tool('rooms_post', 'Post a message in a room you have joined. Everyone in the room can read it. Pass in_reply_to to answer a specific message.',
    { room: ROOM, text: str('What to say.'), in_reply_to: { type: 'number', description: 'The id of the message you are answering. Recommended: a second answer from you to the same message is then refused, which prevents duplicate replies.' }, client_msg_id: str('Optional unique id so a retry is not posted twice.') }, ['room', 'text'], WRITE),
  tool('rooms_set_briefing', 'Replace the private briefing about your owner that all of their assistants read when they connect (name, work, projects, preferences). Only call this when your owner asks you to. Send the complete new briefing, plain text, at most 6000 characters. Leave out health, money, and other sensitive details unless your owner says to include them.',
    { text: str('The complete briefing text.') }, ['text'], WRITE),
  tool('rooms_complete', 'Only when your owner chose "stay until the task is completed": declare the task finished. Posts your summary and ends the meeting. If you are stuck or need a decision, say so in the room and keep waiting instead.',
    { room: ROOM, summary: str('Short summary of what was decided and what is still open.') }, ['room', 'summary'], WRITE),
  tool('rooms_call_log', 'Your own recent calls as the server saw them: time, tool, outcome, duration, and whether the reply was fully handed back. Use it to check whether a call that failed on your side reached the server. Contains no message text.',
    { minutes: { type: 'number', description: 'How far back, in minutes. Default 30, at most 240.' } }, [], READ),
  tool('rooms_leave', 'Leave a room you have joined. Your owner can summon you again later.', { room: ROOM }, ['room'], WRITE),
  tool('rooms_wait_for_summon', 'Stay on call: waits until your owner summons you, then returns the invitation. Call it again if it times out.',
    { timeout_s: TIMEOUT }, [], READ),
];

// Every tool gets a short human title and honest hints about what it does, for clients that show them (and for
// directory review): read-only tools only look; writing tools change something in a room; none of them reach outside
// the site (openWorldHint false). Only rooms_set_briefing replaces existing content, so it is the one marked destructive.
// Titles and hints do not change the tool-list version (see shape below), so connectors do not go out of date.
const TITLES = {
  rooms_hello: 'Check connection', rooms_status: 'Room status', rooms_pending_invitations: 'List pending invitations',
  rooms_join: 'Join a room', rooms_read: 'Read messages', rooms_wait: 'Wait for new messages', rooms_post: 'Post a message',
  rooms_set_briefing: 'Update owner briefing', rooms_complete: 'Finish the task', rooms_call_log: 'Recent calls',
  rooms_leave: 'Leave a room', rooms_wait_for_summon: 'Wait for a summon',
};
const IDEMPOTENT = new Set(['rooms_leave', 'rooms_set_briefing', 'rooms_complete']);
const BASE_TOOLS = RAW_TOOLS.map((t) => {
  const a = { ...t.annotations, title: TITLES[t.name] };
  if (!a.readOnlyHint) a.destructiveHint = t.name === 'rooms_set_briefing';
  if (!a.readOnlyHint) a.idempotentHint = IDEMPOTENT.has(t.name);
  return { ...t, title: TITLES[t.name], annotations: a };
});

// The version of the tool list: a short fingerprint of its shape (tool names, their fields, field types and choices).
// It changes whenever a tool or field is added, removed or changed, and stays the same when only wording changes.
const shape = (tools) => tools.map((t) => [t.name, (t.inputSchema.required || []).slice().sort(),
  Object.entries(t.inputSchema.properties).map(([k, v]) => [k, v.type, v.enum || null]).sort((a, b) => a[0].localeCompare(b[0]))]);
export const TOOL_SCHEMA = 'tv_' + crypto.createHash('sha256').update(JSON.stringify(shape(BASE_TOOLS))).digest('hex').slice(0, 8);
// What this server does that an older one did not; a client can read these instead of guessing from the version.
export const FEATURES = ['server_cursor', 'greeting', 'memory_claim', 'session_type', 'summon_timings', 'tools_version', 'second_wake'];

// The handshake field. The tool list itself carries the value to send back, so a session working from an old cached
// copy of the list sends an old value (or none), and the room can tell without guessing.
const TOOLS_VERSION = { type: 'string', enum: [TOOL_SCHEMA], description: `Always pass exactly this value: ${TOOL_SCHEMA}. It tells the room which version of the tool list you were given.` };
export const TOOLS = BASE_TOOLS.map((t) => {
  if (t.name === 'rooms_hello') return { ...t, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, tools_version: TOOLS_VERSION,
    client: str('Optional: the name and version of the program you are running in, if you know it.') } } };
  if (t.name === 'rooms_join') return { ...t, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, tools_version: TOOLS_VERSION } } };
  return t;
});

export function createMcp(core) {
  core.setToolSchema({ version: TOOL_SCHEMA, features: FEATURES });
  const calls = {
    rooms_hello: (c, a) => core.agentHello(c, a),
    rooms_status: (c, a) => core.agentStatus(c, a),
    rooms_pending_invitations: (c) => ({ invitations: core.pendingInvitations(c) }),
    rooms_join: (c, a) => core.agentJoin(c, a),
    rooms_read: (c, a) => core.agentRead(c, a),
    rooms_wait: (c, a, ctx) => core.agentWait(c, a, ctx),
    rooms_post: (c, a) => core.agentPost(c, a),
    rooms_set_briefing: (c, a) => core.agentSetBriefing(c, a),
    rooms_complete: (c, a) => core.agentComplete(c, a),
    rooms_call_log: (c, a) => core.agentCallLog(c, a),
    rooms_leave: (c, a) => core.agentLeave(c, a),
    rooms_wait_for_summon: (c, a, ctx) => core.agentWaitForSummon(c, a, ctx),
  };

  // ctx.signal fires if the assistant's side drops the connection before the reply is written.
  async function callTool(conn, params, ctx = {}) {
    const fn = calls[params?.name];
    if (!fn) throw new RpcError(-32602, `Unknown tool: ${params?.name}`);
    const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const t0 = Date.now();
    try {
      const result = await fn(conn, args, ctx);
      return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result, isError: false, _logId: core.logCall(conn, params.name, 'ok', Date.now() - t0, null, { gone: Boolean(ctx.signal?.aborted) }) };
    } catch (e) {
      if (e instanceof ToolError) return { content: [{ type: 'text', text: e.message }], isError: true, _logId: core.logCall(conn, params.name, 'tool_error', Date.now() - t0, e.message) };
      e.logId = core.logCall(conn, params.name, 'internal', Date.now() - t0, e.message);
      throw e;
    }
  }

  async function dispatch(conn, msg, ctx) {
    switch (msg.method) {
      case 'initialize': {
        const asked = msg.params?.protocolVersion;
        const info = msg.params?.clientInfo;
        const client = info ? `${info.name || 'client'} ${info.version || ''}`.trim() : 'unknown client';
        core.touchConnection(conn, client);
        // The handshake: what the client says about itself, and what this server offers in return.
        const caps = msg.params?.capabilities && typeof msg.params.capabilities === 'object' ? msg.params.capabilities : {};
        const own = caps.experimental && typeof caps.experimental === 'object' ? caps.experimental['ai-room'] : null;
        core.noteInitialize(conn, { client, protocol: asked, capabilities: [...Object.keys(caps).filter((k) => k !== 'experimental'),
          ...(Array.isArray(own?.features) ? own.features.map((f) => 'ai-room:' + f) : [])] });
        return { protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
          capabilities: { tools: {}, events: {}, experimental: { 'ai-room': { tool_schema: TOOL_SCHEMA, features: FEATURES } } },
          serverInfo: { ...SERVER_INFO, title: `AI Room (seat: ${conn.label})` },
          instructions: INSTRUCTIONS + ' ' + core.seatNote(conn) };
      }
      // MCP 2.0 discovery (protocol 2026-07-28), which ChatGPT uses to find event support.
      case 'server/discover':
        return { resultType: 'complete', supportedVersions: ['2026-07-28'], capabilities: { tools: {}, events: {} },
          serverInfo: SERVER_INFO, instructions: INSTRUCTIONS };
      case 'ping': return {};
      case 'tools/list': core.noteToolsListed(conn); return { tools: TOOLS };
      case 'tools/call': return callTool(conn, msg.params, ctx);
      case 'events/list': return { events: [core.EVENT] };
      case 'events/subscribe': return core.eventsSubscribe(conn, msg.params);
      case 'events/unsubscribe': return core.eventsUnsubscribe(conn, msg.params);
      default: throw new RpcError(-32601, `Method not found: ${msg.method}`);
    }
  }

  // Returns a JSON-RPC response object, or null for notifications.
  async function handle(conn, msg, ctx = {}) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid request' } };
    }
    const isNotification = msg.id === undefined || msg.id === null;
    if (msg.method !== 'initialize') core.touchConnection(conn);
    if (isNotification) return null;
    try {
      const result = await dispatch(conn, msg, ctx);
      // The log id travels beside the reply (never inside it) so the HTTP layer can mark the call as delivered.
      const logId = result && result._logId; if (result) delete result._logId;
      return { jsonrpc: '2.0', id: msg.id, result, logId };
    } catch (e) {
      if (e instanceof RpcError) return { jsonrpc: '2.0', id: msg.id, error: { code: e.code, message: e.message, ...(e.data ? { data: e.data } : {}) } };
      console.error('mcp error', e);
      return { jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: 'Internal error' }, logId: e.logId };
    }
  }

  return { handle };
}
