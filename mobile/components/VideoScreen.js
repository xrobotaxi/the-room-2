// A full-screen player for a video in the chat: plays in the app, with the phone's own controls (play, pause, scrub,
// full screen) and a button to save or share it. It streams from 2Bot2 with the signed-in session, so it starts right away.
import { View, Text, Pressable, Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVideoPlayer, VideoView } from 'expo-video';
import { BASE, authHeaders } from '../lib/api';
import { Icon } from './ui';

function Player({ file, onClose, onSave }) {
  const pad = useSafeAreaInsets();
  const player = useVideoPlayer({ uri: BASE + file.url, headers: authHeaders() }, (p) => { p.loop = true; p.play(); });
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <View style={{ paddingTop: pad.top + 4, paddingHorizontal: 14, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close the video" hitSlop={8}
          style={{ height: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.14)', flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name="back" size={18} color="#fff" /><Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>Back</Text>
        </Pressable>
        <Pressable onPress={onSave} accessibilityRole="button" accessibilityLabel="Save or share the video" hitSlop={8}
          style={{ height: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.14)', flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name="send" size={17} color="#fff" /><Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>Save or share</Text>
        </Pressable>
      </View>
      <VideoView player={player} nativeControls allowsFullscreen allowsPictureInPicture contentFit="contain" style={{ flex: 1 }} />
      <View style={{ height: pad.bottom + 12 }} />
    </View>);
}

export function VideoScreen({ file, onClose, onSave }) {
  return (
    <Modal visible={Boolean(file)} animationType="slide" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      {file ? <Player file={file} onClose={onClose} onSave={() => onSave(file)} /> : null}
    </Modal>);
}
