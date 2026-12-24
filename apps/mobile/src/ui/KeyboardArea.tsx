import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import {
  Keyboard, KeyboardAvoidingView, Platform, ScrollView, TextInput, View,
  type ScrollViewInstance, type ScrollViewProps, type StyleProp, type TextInputInstance, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardVisible, useWebKeyboardInset } from './hooks';

/**
 * Dragging a list or a form closes the keyboard, on phones only. In a browser "on-drag" means any scrolling, also the
 * one the browser does by itself to show the field just touched: the keyboard would close as soon as it opens.
 */
export const KEYBOARD_DISMISS = Platform.select({ web: 'none', ios: 'interactive', default: 'on-drag' } as const);

/**
 * Shrinks its content above the keyboard. Android draws edge to edge, so there too the window no longer
 * resizes by itself. `offset` is how far below the top of the window this view starts: the status bar when
 * nothing is said, plus the header when that is outside. Too small and the keyboard covers the bottom.
 */
export function KeyboardArea({ children, style, offset }: {
  children: React.ReactNode; style?: StyleProp<ViewStyle>; offset?: number;
}) {
  const webInset = useWebKeyboardInset();
  const { top } = useSafeAreaInsets();
  if (Platform.OS === 'web') return <View style={[{ flex: 1, minHeight: 0, paddingBottom: webInset }, style]}>{children}</View>;
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={offset ?? top} style={[{ flex: 1 }, style]}>
      {children}
    </KeyboardAvoidingView>
  );
}

/** Room for the home indicator, gone while the keyboard covers it. Put it under composers and footers. */
export function BottomInset({ min = 0 }: { min?: number }) {
  const { bottom } = useSafeAreaInsets();
  const keyboard = useKeyboardVisible();
  const webInset = useWebKeyboardInset();
  return <View style={{ height: keyboard || webInset > 0 ? min : Math.max(bottom, min) }} />;
}

/** Height of <Header>, which sits above most forms. */
const HEADER_HEIGHT = 60;

type ScrollToInput = (input: TextInputInstance | null) => void;
const KeyboardScrollContext = createContext<ScrollToInput | null>(null);
/** Lets a Field scroll itself above the keyboard when it gets the focus. */
export const useKeyboardScrollToInput = () => useContext(KeyboardScrollContext);

/** ScrollView for forms: stays above the keyboard and keeps the focused field in sight. */
export function KeyboardScrollView({
  children, keyboardInputOffset = 24, offset, ...props
}: ScrollViewProps & { keyboardInputOffset?: number; offset?: number }) {
  const { top } = useSafeAreaInsets();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scrollToInput = useCallback<ScrollToInput>((input) => {
    if (!input || !scrollRef.current || Platform.OS === 'web') return;
    try {
      scrollRef.current.scrollResponderScrollNativeHandleToKeyboard(input, keyboardInputOffset, true);
    } catch {
      // The field went away between the keyboard event and this frame.
    }
  }, [keyboardInputOffset]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const subscription = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => {
      // One frame later KeyboardAvoidingView has its new height.
      requestAnimationFrame(() => scrollToInput(TextInput.State.currentlyFocusedInput() as TextInputInstance | null));
    });
    return () => subscription.remove();
  }, [scrollToInput]);

  return (
    <KeyboardArea offset={offset ?? top + HEADER_HEIGHT}>
      <ScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={KEYBOARD_DISMISS}
        {...props}
      >
        <KeyboardScrollContext.Provider value={scrollToInput}>{children}</KeyboardScrollContext.Provider>
      </ScrollView>
    </KeyboardArea>
  );
}
