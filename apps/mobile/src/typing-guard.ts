import { TextInput } from 'react-native';

/** True while a text field has the focus: not the moment to reload the app. */
export function isTyping(): boolean {
  if (typeof document !== 'undefined') {
    const tag = document.activeElement?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA';
  }
  return Boolean(TextInput.State.currentlyFocusedInput());
}
