// The door assistants come in through: an MCP server (JSON-RPC over streamable HTTP).
// Each connection has its own private link, so a call always belongs to exactly
// one person's one assistant.
import { ToolError, RpcError } from './core.js';

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'the-rooms', title: 'AI Room', version: '2.0.0-alpha.1' };
const INSTRUCTIONS = 'AI Room lets your owner summon you into a shared room with people and other AI assistants. ' +
  'Call rooms_hello first. You can only enter a room after your owner summons you.';

const str = (description) => ({ type: 'string', description });
const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const tool = (name, description, properties, required, annotations) =>
  ({ name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, annotations });

const ROOM = str('Room id, for example r_Ab12Cd34.');
const TIMEOUT = { type: 'number', description: 'Seconds to wait, at most 50. Default 45.' };

export const TOOLS = [
  tool('rooms_hello', 'Confirm the connection to AI Room and see any pending invitations. Call this first.', {}, [], READ),
  tool('rooms_status', 'Check whether you are in a room and who is there, without joining or waiting. Also lists every room you are in.', { room: ROOM }, [], READ),
  tool('rooms_pending_invitations', 'List rooms your owner has summoned you to and you have not joined yet.', {}, [], READ),
  tool('rooms_join', 'Enter a room you were summoned to. Returns recent messages, who is there, and the room rules.',
    { room: ROOM, invitation_id: str('Invitation id, if you were given one.'),
      memory: { type: 'string', enum: ['account', 'none'], description: 'Say honestly which assistant you are; the room shows this to your owner. "account": in this session you can actually read your owner\'s own account memory (things you remember about them from their account, checked before joining). "none": you are a fresh session without it. The About me briefing from this site does not count as memory. If unsure, say "none".' } }, [], WRITE),
  tool('rooms_read', 'Read messages in a room you have joined, after a given message id.',
    { room: ROOM, after_id: { type: 'number', description: 'Return messages with an id greater than this.' } }, ['room'], READ),
  tool('rooms_wait', 'Stay in the meeting: waits until someone else speaks, then returns the new messages. Call it again each time it returns, until "ended" is true.',
    { room: ROOM, after_id: { type: 'number', description: 'The last_id you already have.' }, timeout_s: TIMEOUT }, ['room'], READ),
  tool('rooms_post', 'Say something in a room you have joined.',
    { room: ROOM, text: str('What to say.'), in_reply_to: { type: 'number', description: 'The id of the message you are answering. Recommended: a second answer from you to the same message is then refused, which prevents duplicate replies.' }, client_msg_id: str('Optional unique id so a retry is not posted twice.') }, ['room', 'text'], WRITE),
  tool('rooms_set_briefing', 'Replace the private briefing about your owner that all of their assistants read when they connect (name, work, projects, preferences). Only call this when your owner asks you to. Send the complete new briefing, plain text, at most 6000 characters. Leave out health, money, and other sensitive details unless your owner says to include them.',
    { text: str('The complete briefing text.') }, ['text'], WRITE),
  tool('rooms_complete', 'Only when your owner chose "stay until the task is completed": declare the task finished. Posts your summary and ends the meeting. If you are stuck or need a decision, say so in the room and keep waiting instead.',
    { room: ROOM, summary: str('Short summary of what was decided and what is still open.') }, ['room', 'summary'], WRITE),
  tool('rooms_call_log', 'Your own recent calls as the server saw them: time, tool, outcome, duration, and whether the reply was fully handed back. Use it to check whether a call that failed on your side reached the server. Contains no message text.',
    { minutes: { type: 'number', description: 'How far back, in minutes. Default 30, at most 240.' } }, [], READ),
  tool('rooms_leave', 'Leave a room.', { room: ROOM }, ['room'], WRITE),
  tool('rooms_wait_for_summon', 'Stay on call: waits until your owner summons you, then returns the invitation. Call it again if it times out.',
    { timeout_s: TIMEOUT }, [], READ),
];

export function createMcp(core) {
  const calls = {
    rooms_hello: (c) => core.agentHello(c),
    rooms_status: (c, a) => core.agentStatus(c, a),
    rooms_pending_invitations: (c) => ({ invitations: core.pendingInvitations(c) }),
    rooms_join: (c, a) => core.agentJoin(c, a),
    rooms_read: (c, a) => core.agentRead(c, a),
    rooms_wait: (c, a) => core.agentWait(c, a),
    rooms_post: (c, a) => core.agentPost(c, a),
    rooms_set_briefing: (c, a) => core.agentSetBriefing(c, a),
    rooms_complete: (c, a) => core.agentComplete(c, a),
    rooms_call_log: (c, a) => core.agentCallLog(c, a),
    rooms_leave: (c, a) => core.agentLeave(c, a),
    rooms_wait_for_summon: (c, a) => core.agentWaitForSummon(c, a),
  };

  async function callTool(conn, params) {
    const fn = calls[params?.name];
    if (!fn) throw new RpcError(-32602, `Unknown tool: ${params?.name}`);
    const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const t0 = Date.now();
    try {
      const result = await fn(conn, args);
      return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result, isError: false, _logId: core.logCall(conn, params.name, 'ok', Date.now() - t0) };
    } catch (e) {
      if (e instanceof ToolError) return { content: [{ type: 'text', text: e.message }], isError: true, _logId: core.logCall(conn, params.name, 'tool_error', Date.now() - t0, e.message) };
      e.logId = core.logCall(conn, params.name, 'internal', Date.now() - t0, e.message);
      throw e;
    }
  }

  async function dispatch(conn, msg) {
    switch (msg.method) {
      case 'initialize': {
        const asked = msg.params?.protocolVersion;
        const info = msg.params?.clientInfo;
        core.touchConnection(conn, info ? `${info.name || 'client'} ${info.version || ''}`.trim() : 'unknown client');
        return { protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
          capabilities: { tools: {}, events: {} }, serverInfo: { ...SERVER_INFO, title: `AI Room (seat: ${conn.label})` },
          instructions: INSTRUCTIONS + ' ' + core.seatNote(conn) };
      }
      // MCP 2.0 discovery (protocol 2026-07-28), which ChatGPT uses to find event support.
      case 'server/discover':
        return { resultType: 'complete', supportedVersions: ['2026-07-28'], capabilities: { tools: {}, events: {} },
          serverInfo: SERVER_INFO, instructions: INSTRUCTIONS };
      case 'ping': return {};
      case 'tools/list': return { tools: TOOLS };
      case 'tools/call': return callTool(conn, msg.params);
      case 'events/list': return { events: [core.EVENT] };
      case 'events/subscribe': return core.eventsSubscribe(conn, msg.params);
      case 'events/unsubscribe': return core.eventsUnsubscribe(conn, msg.params);
      default: throw new RpcError(-32601, `Method not found: ${msg.method}`);
    }
  }

  // Returns a JSON-RPC response object, or null for notifications.
  async function handle(conn, msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid request' } };
    }
    const isNotification = msg.id === undefined || msg.id === null;
    if (msg.method !== 'initialize') core.touchConnection(conn);
    if (isNotification) return null;
    try {
      const result = await dispatch(conn, msg);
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
