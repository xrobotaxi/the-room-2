// The one bottom sheet: a grabber, a title and a Close button at the top, what scrolls in the middle, and the main buttons fixed at
// the bottom, so they are always in view. Closes by Close, by a pull down on the top part, or by a tap outside it.
import { useEffect, useRef } from 'react';
import { View, Text, Pressable, ScrollView, useWindowDimensions, Animated, PanResponder, Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from '../lib/theme';
import { useReduceMotion } from '../lib/motion';
import { IconButton } from './ui';

export function Sheet({ open, onClose, title, footer, children }) {
  const pad = useSafeAreaInsets(); const reduce = useReduceMotion();
  const { fontScale } = useWindowDimensions(); const pin = fontScale < 1.4; // with very large text a fixed footer would leave no room for the rest, so all of it scrolls
  const y = useRef(new Animated.Value(0)).current;
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => { if (open) y.setValue(0); }, [open, y]);
  const back = () => Animated.spring(y, { toValue: 0, bounciness: 0, useNativeDriver: true }).start();
  const drag = useRef(PanResponder.create({
    // Takes the touch as it lands: iPhone does not offer it again once the finger moves. Close, inside it, still gets its own taps.
    onStartShouldSetPanResponder: () => true,
    onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => { if (g.dy > 90 || g.vy > 0.8) close.current?.(); else back(); },
    onPanResponderTerminate: back,
  })).current;
  return (
    <Modal visible={open} animationType={reduce ? 'fade' : 'slide'} transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
        {/* Screen readers use the Close button; this is only the tap outside. */}
        <Pressable style={{ flex: 1 }} onPress={onClose} accessible={false} />
        <Animated.View style={{ maxHeight: '88%', backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, borderColor: C.line, paddingHorizontal: 20, paddingBottom: pad.bottom + 16, transform: [{ translateY: y }] }}>
          <View {...drag.panHandlers} style={{ paddingTop: 10, paddingBottom: 10 }}>
            <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: C.edge, alignSelf: 'center', marginBottom: 8 }} />
            <View style={{ flexDirection: 'row', alignItems: pin ? 'center' : 'flex-start', gap: 12 }}>
              <Text accessibilityRole="header" maxFontSizeMultiplier={1.5} style={{ flex: 1, color: C.text, fontSize: 22, fontWeight: '700' }}>{title}</Text>
              <IconButton icon="x" label="Close" round onPress={onClose} />
            </View>
          </View>
          {pin || !footer ? <>
            <View style={{ flexShrink: 1 }}>{children}</View>
            {footer ? <View style={{ paddingTop: 12 }}>{footer}</View> : null}
          </> : <ScrollView>{children}<View style={{ paddingTop: 12 }}>{footer}</View></ScrollView>}
        </Animated.View>
      </View>
    </Modal>
  );
}
