import { useCallback, useEffect, useState, useRef } from 'react';
import { View, Text, ScrollView, Alert, Pressable, TextInput, KeyboardAvoidingView, Platform, RefreshControl, Modal } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get, post } from '../../../lib/api';
import { C } from '../../../lib/theme';
import { IconButton, Icon, Button, Glow, ErrorText, barTop } from '../../../components/ui';
import { allAgents } from '../../../lib/rooms';
import { today, shiftDay } from '../../../lib/dates';

const STATUS = { todo: ['To do', '#2a2c36', '#d5d8e0'], doing: ['Doing', '#1b2a4d', '#9dbcff'], done: ['Done', '#173524', '#7fdca6'] };
const TEAM = '__team'; // "The AI team": starts a Super Collab team task instead of a plain task.
const addDay = (days) => shiftDay(today(), days);
const statusOf = (t) => (t.done ? 'done' : t.status === 'doing' || t.pct > 0 ? 'doing' : 'todo');
const pctOf = (t) => (t.done ? 100 : Math.max(0, Math.min(100, Number(t.pct) || 0)));
const dueText = (d) => (d ? 'due ' + new Date(d + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' }) : 'no due date');

const Bar = ({ pct, color, tall }) => (
  <View style={{ height: tall ? 8 : 6, borderRadius: 4, backgroundColor: C.line, overflow: 'hidden', marginTop: 6 }}><View style={{ width: `${pct}%`, height: '100%', backgroundColor: color }} /></View>
);
const Tile = ({ n, label, color }) => (
  <View style={{ flex: 1, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 8 }}>
    <Text style={{ color: color || C.text, fontSize: 24, fontWeight: '700' }}>{n}</Text>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: C.mute, fontSize: 12, marginTop: 2 }}>{label}</Text>
  </View>
);

export default function Board() {
  const { id } = useLocalSearchParams(); const router = useRouter(); const pad = useSafeAreaInsets();
  const [room, setRoom] = useState(null); const [tasks, setTasks] = useState([]); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false); const [text, setText] = useState('');
  const [addOwner, setAddOwner] = useState(''); const [addDue, setAddDue] = useState('');
  const [members, setMembers] = useState([]); const [ais, setAis] = useState([]);
  const [ed, setEd] = useState(null); // the task being edited: { id, text, owner, due, status, pct }
  const [saving, setSaving] = useState(false); const [popErr, setPopErr] = useState(''); // popErr: shown inside the open pop-up, which stays open so nothing typed is lost
  const [recaps, setRecaps] = useState(null); const [recapErr, setRecapErr] = useState(false); const [openRecap, setOpenRecap] = useState(null); const [recapping, setRecapping] = useState(false);
  const roomRef = useRef(id);
  const oops = (title) => (e) => Alert.alert(title, e.message); // the page is long, so a message at its top would be off screen
  const [memText, setMemText] = useState(''); const [memKind, setMemKind] = useState('fact'); const [memBusy, setMemBusy] = useState(false);
  const load = useCallback(async () => { setBusy(true); try { const v = await get(`/rooms/${id}`); setRoom(v.room); setTasks(v.room.tasks || []); setMembers((v.members || []).map((p) => p.name)); setAis([...new Set(allAgents(v).map((a) => a.label))]); setErr(''); } catch (e) { setErr(e.message); } finally { setBusy(false); } }, [id]);
  useEffect(() => { load(); }, [load]);
  // Recaps and room memory, the same two sections the website's board has under the tasks.
  // A reply that arrives after the person has moved to another room is dropped, and a failed load says so instead of reading as "No recaps yet".
  const loadRecaps = useCallback(async () => {
    const forRoom = id; setRecapErr(false);
    try { const r = (await get(`/rooms/${forRoom}/recaps`)).recaps || []; if (roomRef.current !== forRoom) return; setRecaps(r); setOpenRecap((o) => o ?? r[0]?.id ?? null); }
    catch { if (roomRef.current === forRoom) setRecapErr(true); }
  }, [id]);
  useEffect(() => { roomRef.current = id; setRecaps(null); setOpenRecap(null); setRecapErr(false); loadRecaps(); }, [id, loadRecaps]);
  const newRecap = async () => { setRecapping(true); try { const r = await post(`/rooms/${id}/recap`); if (r.tasks) setTasks(r.tasks); setOpenRecap(null); await loadRecaps(); } catch (e) { oops('No recap was made')(e); } finally { setRecapping(false); } };
  const remember = async () => { const x = memText.trim(); if (!x || memBusy) return; setMemBusy(true); try { const r = await post(`/rooms/${id}/board`, { action: 'remember', text: x, kind: memKind }); setRoom((o) => ({ ...o, board: { ...o.board, memory: r.memory } })); setMemText(''); } catch (e) { oops('That was not saved')(e); } finally { setMemBusy(false); } };
  const retire = (m) => Alert.alert('Retire this entry?', `"${m.text}"\n\nAIs joining the room are no longer given it. It is kept on file, not erased.`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Retire', style: 'destructive', onPress: async () => { try { const r = await post(`/rooms/${id}/board`, { action: 'forget', memory: m.id }); setRoom((o) => ({ ...o, board: { ...o.board, memory: r.memory } })); } catch (e) { oops('That was not retired')(e); } } }]);
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
  const when = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };
  const closeAdd = () => { setAdding(false); setText(''); setAddOwner(''); setAddDue(''); setPopErr(''); };
  const add = async () => {
    const t = text.trim(); if (!t || saving) return; setSaving(true); setPopErr('');
    try {
      if (addOwner === TEAM) {
        // Same as the website: a team task is started on the board, and the lead splits it up.
        const v = await post(`/rooms/${id}/board`, { action: 'start', title: t });
        setRoom((r) => ({ ...r, board: v.board }));
      } else {
        const list = (await post(`/rooms/${id}/tasks`, { text: t, ...(addOwner ? { owner: addOwner } : {}) })).tasks;
        const made = list.filter((x) => x.text === t && !x.done).pop();
        setTasks(list);
        // The task exists by now, so a failure here must not leave the pop-up open: adding again would make a second one.
        if (made && addDue) { try { setTasks((await post(`/rooms/${id}/tasks/${made.id}/update`, { due: addDue })).tasks); } catch (e) { oops('Added without the due date')(e); } }
      }
      closeAdd(); setErr('');
    } catch (e) { setPopErr(e.message); } finally { setSaving(false); }
  };
  const toggle = async (t) => { try { setTasks((await post(`/rooms/${id}/tasks/${t.id}/toggle`)).tasks); } catch (e) { oops('That did not change')(e); } };

  const open = (t) => { setPopErr(''); setEd({ id: t.id, text: t.text, owner: t.owner || '', due: t.due || '', status: statusOf(t), pct: pctOf(t) }); };
  const save = async () => {
    if (!ed || !ed.text.trim()) return; setSaving(true); setPopErr('');
    try {
      const body = { text: ed.text.trim(), owner: ed.owner, due: ed.due, status: ed.status };
      if (ed.status === 'doing') body.pct = ed.pct > 0 && ed.pct < 100 ? ed.pct : 50;
      setTasks((await post(`/rooms/${id}/tasks/${ed.id}/update`, body)).tasks); setEd(null); setErr('');
    } catch (e) { setPopErr(e.message); } finally { setSaving(false); }
  };
  const remove = () => Alert.alert('Delete this task?', 'It comes off the board for everyone.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { try { setTasks((await post(`/rooms/${id}/tasks/${ed.id}/delete`)).tasks); setEd(null); } catch (e) { setPopErr(e.message); } } }]);
  const shiftDue = (days) => setEd({ ...ed, due: shiftDay(ed.due || today(), days) });

  // Same numbers as the website board: team tasks, split into their parts (a task with no parts counts as one).
  const bt = room?.board?.tasks || [];
  const kidsOf = (id) => bt.filter((t) => t.parent === id);
  const partPct = (t) => (t.status === 'verified' ? 100 : t.status === 'review' ? 80 : t.status === 'claimed' ? 40 : 0);
  const teamLeaves = bt.filter((t) => !t.parent).flatMap((r) => { const k = kidsOf(r.id); return k.length ? k : [r]; });
  const ownerOf = (t) => t.owner || t.lead || 'Nobody yet';
  // Same counting as the website board: the room's tasks plus the team board's parts, as one list.
  const units = [...tasks.map((t) => ({ owner: t.owner || 'Nobody yet', pct: pctOf(t), status: statusOf(t), late: Boolean(!t.done && t.due && t.due < today()) })),
    ...teamLeaves.map((t) => ({ owner: ownerOf(t), pct: partPct(t), status: t.status === 'verified' ? 'done' : t.status === 'open' ? 'todo' : 'doing', late: false }))];
  const done = units.filter((u) => u.status === 'done').length; const doing = units.filter((u) => u.status === 'doing').length;
  const todo = units.filter((u) => u.status === 'todo').length; const late = units.filter((u) => u.late).length;
  const overall = units.length ? Math.round(units.reduce((n, u) => n + u.pct, 0) / units.length) : 0;
  const owners = [...new Set(units.map((u) => u.owner))].map((o) => { const own = units.filter((u) => u.owner === o); const d = own.filter((u) => u.status === 'done').length;
    return { name: o, open: own.length - d, done: d, pct: Math.round(own.reduce((n, u) => n + u.pct, 0) / own.length) }; });

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Glow />
      <View style={{ paddingTop: barTop(pad), paddingHorizontal: 14, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
        <IconButton icon="back" label="Back to the room" color="none" onPress={() => (router.canGoBack() ? router.back() : router.replace(`/room/${id}`))} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ color: C.text, fontSize: 17, fontWeight: '600' }}>Work board</Text>
          <Text numberOfLines={1} style={{ color: C.mute, fontSize: 12 }}>{room?.name || ' '}</Text>
        </View>
        <Button title="Add task" onPress={() => setAdding(true)} style={{ minHeight: 44, borderRadius: 12 }} />
      </View>
      <ScrollView automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: 16, paddingBottom: pad.bottom + 24, gap: 10 }} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={busy} onRefresh={() => { load(); loadRecaps(); }} tintColor={C.accent} />}>
        <ErrorText>{err}</ErrorText>
        {!room && err ? <Button title="Try again" kind="plain" onPress={() => { load(); loadRecaps(); }} /> : null}
        {room ? <>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Tile n={units.length} label="Tasks" /><Tile n={done} label="Done" color={C.good} /><Tile n={doing} label="Doing" /><Tile n={todo} label="To do" /><Tile n={late} label="Late" color={late ? C.danger : undefined} />
        </View>
        <View style={{ borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}><Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Overall progress</Text><Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{overall}%</Text></View>
          <Bar pct={overall} color={overall === 100 ? C.good : C.accent} tall />
        </View>
        {owners.length ? <Text accessibilityRole="header" style={{ color: C.text, fontSize: 15, fontWeight: '600', marginTop: 8 }}>Who is doing what</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 12 }}>
          {owners.map((o) => (
            <View key={o.name} style={{ width: '47%', flexGrow: 1 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 8 }}><Text numberOfLines={1} style={{ color: C.text, fontSize: 14, fontWeight: '600', flexShrink: 1 }}>{o.name}</Text><Text style={{ color: C.mute, fontSize: 13 }}>{`${o.open} open · ${o.done} done`}</Text></View>
              <Bar pct={o.pct} color={o.open ? C.accent : C.good} />
            </View>))}
        </View>
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 15, fontWeight: '600', marginTop: 8 }}>Team tasks</Text>
        {!teamLeaves.length ? <Text style={{ color: C.mute, fontSize: 15, lineHeight: 22 }}>No team tasks yet. The AIs in the room add them when they start work on the board.</Text> : null}
        {teamLeaves.map((t) => { const st = t.status === 'verified' ? 'done' : t.status === 'open' ? 'todo' : 'doing'; const [label, bg, ink] = STATUS[st]; return (
          <View key={t.id} style={{ borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: 14, padding: 12, gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Text style={{ color: C.text, fontSize: 15, fontWeight: '600', flex: 1 }}>{t.title}</Text>
              <Text style={{ fontSize: 12, fontWeight: '600', borderRadius: 8, paddingVertical: 2, paddingHorizontal: 8, overflow: 'hidden', backgroundColor: bg, color: ink }}>{label}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text numberOfLines={1} style={{ color: C.mute, fontSize: 13, flexShrink: 1 }}>{ownerOf(t)}</Text><Text style={{ color: C.mute, fontSize: 13 }}>{partPct(t)}%</Text></View>
          </View>); })}
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 15, fontWeight: '600', marginTop: 8 }}>To-dos</Text>
        {!tasks.length && !busy ? <Text style={{ color: C.mute, fontSize: 15, lineHeight: 22 }}>No tasks yet. Tap Add task, or ask an AI in the room to put one on the board.</Text> : null}
        {tasks.map((t) => { const s = statusOf(t); const [label, bg, ink] = STATUS[s]; return (
          <View key={t.id} style={{ borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: 14, padding: 12, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <Pressable onPress={() => toggle(t)} accessibilityRole="checkbox" accessibilityState={{ checked: Boolean(t.done) }} accessibilityLabel={`${t.text}, done`} hitSlop={8}
              style={{ width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: t.done ? C.good : C.edge, backgroundColor: t.done ? C.good : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
              {t.done ? <Icon name="check" size={16} color="#06240f" /> : null}
            </Pressable>
            <Pressable onPress={() => open(t)} accessibilityRole="button" accessibilityLabel={`Edit task: ${t.text}`} style={{ flex: 1, minWidth: 0, gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: C.text, fontSize: 15, fontWeight: '600', flex: 1 }}>{t.text}</Text>
                <Text style={{ fontSize: 12, fontWeight: '600', borderRadius: 8, paddingVertical: 2, paddingHorizontal: 8, overflow: 'hidden', backgroundColor: bg, color: ink }}>{label}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text numberOfLines={1} style={{ color: C.mute, fontSize: 13, flexShrink: 1 }}>{t.owner || 'Nobody yet'} · {t.done ? 'finished' : dueText(t.due)}</Text><Text style={{ color: C.mute, fontSize: 13 }}>{pctOf(t)}%</Text></View>
            </Pressable>
          </View>); })}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
          <Text accessibilityRole="header" style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Recaps</Text>
          <Pressable onPress={newRecap} disabled={recapping} accessibilityRole="button" accessibilityLabel="New recap" hitSlop={8} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: C.line, justifyContent: 'center', opacity: recapping ? 0.5 : 1 }}>
            <Text style={{ color: C.text, fontSize: 13, fontWeight: '600' }}>{recapping ? 'Writing…' : room?.pro ? 'New recap' : 'New recap (Pro)'}</Text>
          </Pressable>
        </View>
        {recapErr ? (
          <Pressable onPress={loadRecaps} accessibilityRole="button" accessibilityLabel="Recaps did not load. Try again" style={{ borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: 14, padding: 12 }}>
            <Text style={{ color: C.text, fontSize: 14, lineHeight: 20 }}>Recaps did not load. Tap to try again.</Text>
          </Pressable>) : null}
        {!recapErr && recaps === null ? <Text style={{ color: C.mute, fontSize: 14 }}>Loading…</Text> : null}
        {!recapErr && recaps && !recaps.length ? <Text style={{ color: C.mute, fontSize: 14, lineHeight: 20 }}>No recaps yet. When an AI marks a task complete, its summary is kept here too.</Text> : null}
        {(recapErr ? [] : recaps || []).slice(0, 10).map((r) => { const on = openRecap === r.id; return (
          <Pressable key={r.id} onPress={() => setOpenRecap(on ? null : r.id)} accessibilityRole="button" accessibilityState={{ expanded: on }} style={{ borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: 14, padding: 12, gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ color: C.text, fontSize: 14, fontWeight: '600', flex: 1 }}>{r.kind === 'complete' ? `${r.by || 'An AI'} finished a task` : 'Recap'}</Text>
              <Text style={{ color: C.mute, fontSize: 12 }}>{when(r.at)}</Text>
            </View>
            <Text numberOfLines={on ? undefined : 2} style={{ color: on ? C.text : C.mute, fontSize: 14, lineHeight: 20 }}>{r.text}</Text>
          </Pressable>); })}
        {room?.board ? (
          <>
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 15, fontWeight: '600', marginTop: 8 }}>Room memory</Text>
            <Text style={{ color: C.mute, fontSize: 13, lineHeight: 18 }}>Short facts and decisions that every AI assistant is given when it joins this room.</Text>
            {!(room.board.memory || []).length ? <Text style={{ color: C.mute, fontSize: 14 }}>Nothing saved yet.</Text> : null}
            {(room.board.memory || []).map((m) => (
              <View key={m.id} style={{ borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: 14, padding: 12, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: C.text, fontSize: 14, lineHeight: 20 }}>{m.text}</Text>
                  <Text style={{ color: C.mute, fontSize: 12 }}>{cap(m.kind)} · {m.by}</Text>
                </View>
                <Pressable onPress={() => retire(m)} accessibilityRole="button" accessibilityLabel={`Retire: ${m.text}`} hitSlop={8} style={{ minHeight: 36, paddingHorizontal: 10, justifyContent: 'center' }}><Text style={{ color: C.mute, fontSize: 13, fontWeight: '600' }}>Retire</Text></Pressable>
              </View>))}
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {['fact', 'decision', 'preference', 'question'].map((k) => { const on = memKind === k; return (
                <Pressable key={k} onPress={() => setMemKind(k)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ flex: 1, minHeight: 36, borderRadius: 10, borderWidth: 1, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accent + '33' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                  <Text numberOfLines={1} style={{ color: C.text, fontSize: 12, fontWeight: '600' }}>{cap(k)}</Text>
                </Pressable>); })}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput accessibilityLabel="Remember" style={{ flex: 1, minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, color: C.text, fontSize: 15, paddingHorizontal: 12 }} placeholder="For example: Launch day is Monday" placeholderTextColor={C.hint} value={memText} onChangeText={setMemText} onSubmitEditing={remember} returnKeyType="done" maxLength={400} />
              <Button title="Remember" onPress={remember} style={{ minHeight: 46, borderRadius: 12 }} />
            </View>
          </>
        ) : null}
        </> : null}
      </ScrollView>
      <Modal visible={adding} transparent animationType="fade" onRequestClose={closeAdd}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 20, gap: 14 }}>
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 20, fontWeight: '700' }}>Add a task</Text>
            <TextInput accessibilityLabel="Task" autoFocus style={{ height: 50, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.bg, color: C.text, fontSize: 16, paddingHorizontal: 16 }} placeholder="What needs doing?" placeholderTextColor={C.hint} value={text} onChangeText={setText} onSubmitEditing={add} returnKeyType="done" maxLength={200} />
            <Text style={{ color: C.mute, fontSize: 13 }}>Who is it for</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {['', ...members, ...ais.filter((n) => !members.includes(n)), TEAM].map((n) => { const on = addOwner === n; return (
                <Pressable key={n || 'nobody'} onPress={() => setAddOwner(n)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ paddingHorizontal: 14, minHeight: 38, borderRadius: 19, borderWidth: 1, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accent + '33' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: on ? C.text : C.mute, fontSize: 14, fontWeight: on ? '600' : '400' }}>{n === TEAM ? 'The AI team' : n || 'Nobody yet'}</Text>
                </Pressable>); })}
            </View>
            {addOwner !== TEAM ? (
              <>
                <Text style={{ color: C.mute, fontSize: 13 }}>Due</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {[['Today', 0], ['Tomorrow', 1], ['+1 week', 7]].map(([label, days]) => { const on = addDue === addDay(days); return (
                    <Pressable key={label} onPress={() => setAddDue(on ? '' : addDay(days))} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ flex: 1, minHeight: 38, borderRadius: 12, borderWidth: 1, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accent + '33' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ color: on ? C.text : C.mute, fontSize: 13 }}>{label}</Text>
                    </Pressable>); })}
                </View>
              </>
            ) : null}
            <ErrorText>{popErr}</ErrorText>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title="Cancel" kind="plain" onPress={closeAdd} style={{ flex: 1 }} />
              <Button title={saving ? 'Adding…' : 'Add'} onPress={add} disabled={saving || !text.trim()} style={{ flex: 1 }} />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <Modal visible={!!ed} transparent animationType="slide" onRequestClose={() => setEd(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, borderColor: C.line, padding: 20, paddingBottom: pad.bottom + 16, gap: 12, maxHeight: '90%' }}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
              <Text accessibilityRole="header" style={{ color: C.text, fontSize: 20, fontWeight: '700' }}>Edit task</Text>
              <TextInput accessibilityLabel="Task" value={ed?.text} onChangeText={(v) => setEd({ ...ed, text: v })} style={{ minHeight: 50, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.bg, color: C.text, fontSize: 16, paddingHorizontal: 16, paddingVertical: 12 }} multiline />
              <Text style={{ color: C.mute, fontSize: 13 }}>Assigned to</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {['', ...members, ...ais.filter((n) => !members.includes(n))].map((n) => { const on = (ed?.owner || '') === n; return (
                  <Pressable key={n || 'nobody'} onPress={() => setEd({ ...ed, owner: n })} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ paddingHorizontal: 14, minHeight: 38, borderRadius: 19, borderWidth: 1, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accent + '33' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: on ? C.text : C.mute, fontSize: 14, fontWeight: on ? '600' : '400' }}>{n || 'Nobody'}</Text>
                  </Pressable>); })}
              </View>
              <Text style={{ color: C.mute, fontSize: 13 }}>Status</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {Object.entries(STATUS).map(([k, [label]]) => { const on = ed?.status === k; return (
                  <Pressable key={k} onPress={() => setEd({ ...ed, status: k, pct: k === 'done' ? 100 : k === 'todo' ? 0 : (ed.pct > 0 && ed.pct < 100 ? ed.pct : 50) })} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ flex: 1, minHeight: 42, borderRadius: 12, borderWidth: 1, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accent + '33' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: on ? C.text : C.mute, fontSize: 14, fontWeight: on ? '600' : '400' }}>{label}</Text>
                  </Pressable>); })}
              </View>
              {ed?.status === 'doing' ? (
                <View style={{ gap: 6 }}>
                  <Text style={{ color: C.mute, fontSize: 13 }}>Progress: {ed.pct}%</Text>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                    <Pressable onPress={() => setEd({ ...ed, pct: Math.max(5, ed.pct - 10) })} accessibilityRole="button" accessibilityLabel="Less progress" style={{ width: 44, height: 40, borderRadius: 12, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.text, fontSize: 20 }}>−</Text></Pressable>
                    <View style={{ flex: 1 }}><Bar pct={ed.pct} color={C.accent} tall /></View>
                    <Pressable onPress={() => setEd({ ...ed, pct: Math.min(95, ed.pct + 10) })} accessibilityRole="button" accessibilityLabel="More progress" style={{ width: 44, height: 40, borderRadius: 12, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.text, fontSize: 20 }}>+</Text></Pressable>
                  </View>
                </View>) : null}
              <Text style={{ color: C.mute, fontSize: 13 }}>Due date</Text>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Pressable onPress={() => shiftDue(-1)} accessibilityRole="button" accessibilityLabel="One day earlier" style={{ width: 44, height: 40, borderRadius: 12, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.text, fontSize: 20 }}>−</Text></Pressable>
                <Text style={{ flex: 1, textAlign: 'center', color: C.text, fontSize: 15 }}>{ed?.due ? new Date(ed.due + 'T12:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : 'No due date'}</Text>
                <Pressable onPress={() => shiftDue(1)} accessibilityRole="button" accessibilityLabel="One day later" style={{ width: 44, height: 40, borderRadius: 12, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.text, fontSize: 20 }}>+</Text></Pressable>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable onPress={() => setEd({ ...ed, due: today() })} accessibilityRole="button" style={{ flex: 1, minHeight: 38, borderRadius: 12, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.mute, fontSize: 13 }}>Today</Text></Pressable>
                <Pressable onPress={() => shiftDue(7)} accessibilityRole="button" style={{ flex: 1, minHeight: 38, borderRadius: 12, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.mute, fontSize: 13 }}>+1 week</Text></Pressable>
                <Pressable onPress={() => setEd({ ...ed, due: '' })} accessibilityRole="button" style={{ flex: 1, minHeight: 38, borderRadius: 12, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.mute, fontSize: 13 }}>Clear</Text></Pressable>
              </View>
              <ErrorText>{popErr}</ErrorText>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                <Button title="Cancel" kind="plain" onPress={() => setEd(null)} style={{ flex: 1 }} />
                <Button title="Save" onPress={save} disabled={saving || !ed?.text?.trim()} style={{ flex: 1 }} />
              </View>
              <Pressable onPress={remove} accessibilityRole="button" style={{ height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.danger, fontSize: 15, fontWeight: '600' }}>Delete task</Text></Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
