/**
 * Outlined text field (M3 OutlinedTextField equivalent), key/value status
 * lines, and switch rows used across Connect/Login/Settings/Profile.
 */
import React, { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, TextInputProps, View } from 'react-native';
import { radii, spacing } from '../tokens';
import { metric, typos } from '../typography';
import { useTarisTheme } from '../ThemeProvider';
import { IconEye, IconEyeOff } from './PilssIcons';

interface FieldProps extends TextInputProps {
  label: string;
  error?: string;
  trailing?: React.ReactNode;
  secureToggle?: boolean;
}

export function PilssTextField({ label, error, trailing, secureToggle, style, ...rest }: FieldProps) {
  const t = useTarisTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const borderColor = error ? t.semantic.error : focused ? t.primary : t.outline;
  return (
    <View>
      <View
        style={[
          styles.field,
          { borderColor, backgroundColor: t.surface },
          focused && { borderWidth: 2 },
        ]}
      >
        <TextInput
          {...rest}
          style={[styles.input, style, { color: t.textPrimary }]}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          secureTextEntry={secureToggle ? !revealed : rest.secureTextEntry}
          placeholderTextColor={t.textDisabled}
        />
        {secureToggle ? (
          <Pressable
            onPress={() => setRevealed((v) => !v)}
            accessibilityLabel={revealed ? 'Hide password' : 'Show password'}
            accessibilityRole="button"
            hitSlop={10}
            style={styles.trailingBtn}
          >
            {revealed ? <IconEyeOff size={22} color={t.textSecondary} /> : <IconEye size={22} color={t.textSecondary} />}
          </Pressable>
        ) : trailing}
      </View>
      <Text style={[styles.label, typos.labelSmall, { color: error ? t.semantic.error : t.textSecondary }]} accessibilityLabel={label}>
        {label.toUpperCase()}
      </Text>
      {error ? <Text style={[typos.bodySmall, { color: t.semantic.error }]}>{error}</Text> : null}
    </View>
  );
}

/** Floating-outlined style label inside the field (M3-like). */
interface StatusLineProps {
  label: string;
  value?: string;
  valueStyle?: 'metric' | 'plain';
  trailing?: React.ReactNode;
}

/** Key/value row used in paired cards, profile details, diagnostics. */
export function PilssStatusLine({ label, value, valueStyle = 'plain', trailing }: StatusLineProps) {
  const t = useTarisTheme();
  return (
    <View style={styles.line}>
      <Text style={[typos.labelSmall, { color: t.textSecondary }]}>{label.toUpperCase()}</Text>
      <View style={styles.lineRight}>
        {trailing}
        {value ? (
          <Text
            style={
              valueStyle === 'metric'
                ? [metric.small, { color: t.textPrimary }]
                : [typos.bodyMedium, { color: t.textPrimary }]
            }
          >
            {value}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

interface SwitchRowProps {
  label: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  disabled?: boolean;
}

export function PilssSwitchRow({ label, value, onValueChange, disabled }: SwitchRowProps) {
  const t = useTarisTheme();
  return (
    <View style={styles.switchRow}>
      <Text style={[typos.bodyLarge, { color: t.textPrimary }]}>{label}</Text>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: t.outline, true: t.primary }}
        thumbColor={value ? t.onPrimary : t.textSecondary}
        accessibilityLabel={label}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radii.medium,
    borderWidth: 1,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  input: {
    flex: 1,
    fontFamily: 'inter_regular',
    fontSize: 16,
    paddingVertical: 14,
  },
  trailingBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    marginTop: 6,
  },
  line: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 3,
  },
  lineRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 1,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.xs,
    minHeight: 44,
  },
});
