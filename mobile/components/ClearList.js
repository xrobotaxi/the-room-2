import { ScrollViewMarker } from 'react-native-screens/experimental';

// iPhone blurs the edges of a list that runs behind other parts of the screen. In a chat that blur fell on the newest message, so it is off here.
// The one child must be the list itself.
const OFF = { top: 'hidden', bottom: 'hidden' };
export default function ClearList({ children }) {
  return <ScrollViewMarker style={{ flex: 1 }} scrollEdgeEffects={OFF}>{children}</ScrollViewMarker>;
}
