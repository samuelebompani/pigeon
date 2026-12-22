import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  type ScrollViewInstance,
  type ScrollViewProps,
  type TextInputInstance,
} from 'react-native';

type ScrollToInput = (input: TextInputInstance | null) => void;

const KeyboardScrollContext = createContext<ScrollToInput | null>(null);

/** Lets a Field scroll itself above the keyboard when it receives focus. */
export function useKeyboardScrollToInput() {
  return useContext(KeyboardScrollContext);
}

/**
 * ScrollView that shrinks above the keyboard on both iOS and Android and
 * automatically scrolls the focused input into view.
 */
export function KeyboardScrollView({
  children,
  keyboardInputOffset = 24,
  ...props
}: ScrollViewProps & { keyboardInputOffset?: number }) {
  const scrollRef = useRef<ScrollViewInstance>(null);

  const scrollToInput = useCallback<ScrollToInput>(
    (input) => {
      if (!input || !scrollRef.current) return;
      scrollRef.current.scrollResponderScrollNativeHandleToKeyboard(input, keyboardInputOffset, true);
    },
    [keyboardInputOffset],
  );

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const eventName = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const subscription = Keyboard.addListener(eventName, () => {
      // Wait a frame so KeyboardAvoidingView has applied the new height.
      requestAnimationFrame(() => {
        const input = TextInput.State.currentlyFocusedInput();
        if (input) {
          scrollRef.current?.scrollResponderScrollNativeHandleToKeyboard(input, keyboardInputOffset, true);
        }
      });
    });
    return () => subscription.remove();
  }, [keyboardInputOffset]);

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'web' ? undefined : 'padding'}
    >
      <ScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        {...props}
      >
        <KeyboardScrollContext.Provider value={scrollToInput}>
          {children}
        </KeyboardScrollContext.Provider>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
