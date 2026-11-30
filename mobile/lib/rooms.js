// Helpers shared by the Rooms list and the room itself.
import { getItem, setItem } from './store';

export const inRoom = (a) => a.state === 'in_room';
export const allAgents = (view) => [...(view?.my_agents || []), ...(view?.other_agents || [])];

// What the Rooms list shows under a room's name: the latest thing said, who is there, and how much is new to you.
export async function summarize(view, userId) {
  const said = (view.messages || []).filter((m) => m.kind !== 'system');
  const last = said[said.length - 1] || null;
  const seen = Number(await getItem('seen_' + view.room.id)) || 0;
  const here = allAgents(view).filter(inRoom);
  return {
    last: last ? { who: last.sender_id === userId ? 'You' : last.from, text: last.text, at: last.at } : null,
    ais: here.map((a) => ({ id: a.id, name: a.label, provider: a.provider })),
    people: (view.members || []).length,
    live: here.length > 0,
    unread: said.filter((m) => m.id > seen && m.sender_id !== userId).length,
  };
}
export const markSeen = (roomId, messages) => { const n = (messages || []).reduce((mx, m) => Math.max(mx, m.id), 0); if (n) return setItem('seen_' + roomId, String(n)); };

// "9:03 PM" today, "Tue" this week, "Nov 26" before that.
export function when(iso) {
  const d = new Date(iso), now = new Date(); const days = Math.floor((now - d) / 86400000);
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (days < 6) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
export const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
