// Reduce Motion (iPhone Settings > Accessibility > Motion). Read once when the app starts and kept up to date, so a screen knows
// the answer the first time it draws and never starts an animation it then has to stop.
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

let reduce = false; const watchers = new Set();
const tell = (on) => { reduce = Boolean(on); watchers.forEach((f) => f(reduce)); };
AccessibilityInfo.isReduceMotionEnabled().then(tell).catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', tell);

export function useReduceMotion() {
  const [on, setOn] = useState(reduce);
  useEffect(() => { setOn(reduce); watchers.add(setOn); return () => { watchers.delete(setOn); }; }, []);
  return on;
}
