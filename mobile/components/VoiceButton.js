// The microphone button in the Plus chat. Tap to start, tap again to stop; the recording is turned into text on the server
// and handed back to the text box, so the person can read it before sending.
import { useState } from 'react';
import { Pressable, ActivityIndicator } from 'react-native';
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import { sendVoice } from '../lib/api';
import { C } from '../lib/theme';
import { Icon } from './ui';

export function VoiceButton({ onText, onError, before }) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [state, setState] = useState('idle'); // idle, recording, working
  const start = async () => {
    try {
      if (before && !(await before())) return;
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) return onError('Allow microphone access in Settings to speak a message.');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setState('recording');
    } catch (e) { setState('idle'); onError('The microphone did not start. ' + (e.message || '')); }
  };
  const finish = async () => {
    setState('working');
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      if (!recorder.uri) throw new Error('Nothing was recorded.');
      const words = await sendVoice(recorder.uri);
      if (words) onText(words); else onError('I did not catch any words. Try again a little closer to the phone.');
    } catch (e) { onError(e.message || 'That recording could not be turned into text.'); }
    setState('idle');
  };
  const rec = state === 'recording';
  return (
    <Pressable onPress={rec ? finish : state === 'idle' ? start : undefined} disabled={state === 'working'} accessibilityRole="button" hitSlop={4}
      accessibilityLabel={rec ? 'Stop recording and turn it into text' : state === 'working' ? 'Turning your recording into text' : 'Speak your message'}
      style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: rec ? C.accent : C.line, backgroundColor: rec ? C.accent : C.bg }}>
      {state === 'working' ? <ActivityIndicator size="small" color={C.mute} /> : <Icon name={rec ? 'stop' : 'mic'} size={20} color={rec ? C.onAccent : C.text} />}
    </Pressable>
  );
}
