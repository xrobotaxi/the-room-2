// A full-screen view of a picture or a video in the chat. A picture just shows, with a button to save or share it. A video plays in the app, with the phone's own controls (play, pause, scrub,
// full screen) and a button to save or share it. The iPhone player cannot stream a clip from 2Bot2's file link (it is
// not sent in pieces and not marked as a video), so the clip is first saved to the phone, then played from there.
import { useEffect, useState } from 'react';
import { View, Text, Pressable, Modal, ActivityIndicator, Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVideoPlayer, VideoView } from 'expo-video';
import { File as FSFile, Paths } from 'expo-file-system';
import { BASE, authHeaders } from '../lib/api';
import { Icon } from './ui';

const saved = new Map(); // file id -> the copy on the phone, so a second play starts at once

function Playing({ uri }) {
  const player = useVideoPlayer({ uri }, (p) => { p.loop = true; p.play(); });
  return <VideoView player={player} nativeControls allowsFullscreen allowsPictureInPicture contentFit="contain" style={{ flex: 1 }} />;
}

function Player({ file, onClose, onSave }) {
  const pad = useSafeAreaInsets();
  const [uri, setUri] = useState(saved.get(file.id) || null); const [err, setErr] = useState('');
  const pic = Boolean(file.image);
  useEffect(() => {
    if (uri || pic) return;
    let live = true;
    (async () => {
      try {
        const dest = new FSFile(Paths.cache, `video-${file.id}-${Date.now()}.mp4`);
        const f = await FSFile.downloadFileAsync(BASE + file.url, dest, { headers: authHeaders() });
        saved.set(file.id, f.uri);
        if (live) setUri(f.uri);
      } catch (e) { if (live) setErr('The video did not load. ' + (e?.message || 'Check your connection and try again.')); }
    })();
    return () => { live = false; };
  }, [file, uri, pic]);
  const chip = { height: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.14)', flexDirection: 'row', alignItems: 'center', gap: 6 };
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <View style={{ paddingTop: pad.top + 4, paddingHorizontal: 14, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} style={chip}>
          <Icon name="back" size={18} color="#fff" /><Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>Back</Text>
        </Pressable>
        <Pressable onPress={onSave} accessibilityRole="button" accessibilityLabel="Save or share" hitSlop={8} style={chip}>
          <Icon name="send" size={17} color="#fff" /><Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>Save or share</Text>
        </Pressable>
      </View>
      {pic ? <Image source={{ uri: BASE + file.url, headers: authHeaders() }} resizeMode="contain" accessibilityLabel={`Picture ${file.name}`} style={{ flex: 1 }} />
        : uri ? <Playing uri={uri} />
        : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 30 }}>
            {err ? <Text style={{ color: '#fff', fontSize: 15, textAlign: 'center' }}>{err}</Text>
              : <><ActivityIndicator color="#fff" size="large" /><Text style={{ color: '#bbb', fontSize: 14 }}>Loading the video…</Text></>}
          </View>}
      <View style={{ height: pad.bottom + 12 }} />
    </View>);
}

export function VideoScreen({ file, onClose, onSave }) {
  return (
    <Modal visible={Boolean(file)} animationType="slide" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      {file ? <Player file={file} onClose={onClose} onSave={() => onSave(file)} /> : null}
    </Modal>);
}
