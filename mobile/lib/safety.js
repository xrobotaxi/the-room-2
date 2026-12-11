// Report and Block (Apple's rule for apps where people chat). Shown only when the server says this account has them (user.safety).
import { Alert, ActionSheetIOS, Platform } from 'react-native';
import { post } from './api';

const REASONS = [['spam', 'Spam'], ['abuse', 'Harassment or hate'], ['sexual', 'Sexual content'], ['violence', 'Violence or threats'], ['other', 'Something else']];

// A native list of choices: the iOS action sheet, or a plain alert elsewhere. onPick gets the index of the chosen option.
export function choose(title, message, options, onPick, destructive = -1) {
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions({ title, message, options: [...options, 'Cancel'], cancelButtonIndex: options.length, destructiveButtonIndex: destructive }, (i) => { if (i < options.length) onPick(i); });
  } else {
    Alert.alert(title, message, [...options.map((o, i) => ({ text: o, style: i === destructive ? 'destructive' : 'default', onPress: () => onPick(i) })), { text: 'Cancel', style: 'cancel' }]);
  }
}

// Who a message can block: the person who wrote it, or the person whose AI wrote it. Never yourself.
export function blockTarget(m, me) {
  if (m.kind === 'human' && m.sender_id && m.sender_id !== me) return { id: m.sender_id, name: m.from };
  if (m.kind === 'agent' && m.owner_id && m.owner_id !== me) return { id: m.owner_id, name: m.owner || 'its owner' };
  return null;
}

// Report a message: pick a reason, then choose whether to block the sender too.
export function reportMessage({ roomId, m, me, done }) {
  const who = blockTarget(m, me);
  choose('Report this message', 'Why are you reporting it? It is hidden for you right away, and we look at every report within 24 hours.', REASONS.map((r) => r[1]), (i) => {
    const reason = REASONS[i][0];
    const send = async (block) => {
      try {
        const r = await post(`/rooms/${roomId}/messages/${m.id}/report`, { reason, block });
        Alert.alert('Thanks for telling us', r.blocked ? `The message is hidden, and you won't see ${who.name} any more. You can undo the block in Settings.` : 'The message is hidden for you. We will look at it within 24 hours.');
        done?.();
      } catch (e) { Alert.alert("Couldn't send the report", e.message); }
    };
    if (!who) return send(false);
    Alert.alert(`Also block ${who.name}?`, `You won't see messages from ${who.name} or their AIs.`, [{ text: 'Just report', onPress: () => send(false) }, { text: 'Report and block', style: 'destructive', onPress: () => send(true) }]);
  });
}

// Block a person after one confirmation.
export function blockPerson({ id, name, done }) {
  Alert.alert(`Block ${name}?`, `You won't see messages from ${name} or their AIs in any room. They are not told. You can undo this in Settings.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Block', style: 'destructive', onPress: async () => { try { await post('/blocks', { user_id: id }); done?.(); } catch (e) { Alert.alert("Couldn't block", e.message); } } },
  ]);
}
