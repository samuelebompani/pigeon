import React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { column } from '../home/column';
import { BottomInset, Header, KeyboardScrollView, Screen, Switch, Txt, useTheme, type IconName } from '../ui';

/** Frame of every settings page. */
export function SettingsPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Screen maxWidth={640}>
      <Header title={title} />
      <KeyboardScrollView contentContainerStyle={[column, { padding: 16, gap: 22 }]}>
        {children}
        <BottomInset min={16} />
      </KeyboardScrollView>
    </Screen>
  );
}

export function ToggleRow({ icon, title, note, value, disabled, onChange }: {
  icon: IconName; title: string; note?: string; value: boolean; disabled?: boolean; onChange: (value: boolean) => void;
}) {
  const { colors } = useTheme();
  // Not a ListRow: what a switch does must be readable to the end.
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, minHeight: 56 }}>
      <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft }}>
        <Ionicons name={icon} size={19} color={colors.primaryDeep} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Txt variant="heading" style={{ fontSize: 15.5 }}>{title}</Txt>
        {note ? <Txt variant="small">{note}</Txt> : null}
      </View>
      <Switch label={title} value={value} disabled={disabled} onValueChange={onChange} />
    </View>
  );
}
