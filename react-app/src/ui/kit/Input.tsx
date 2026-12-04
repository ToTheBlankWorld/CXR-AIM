/**
 * Input — gluestack-style field: rounded-2xl, icon slot, password reveal,
 * focus ring, floating label above, error slot below.
 */
import React, { useState } from 'react';
import { Pressable, Text, TextInput, TextInputProps, View } from 'react-native';
import { cx, type } from '../tokens';
import { useTarisTheme } from '../../design-system/ThemeProvider';
import { MaterialCommunityIcons } from '../../design-system/primitives/PilssIcons';

interface Props extends TextInputProps {
  label: string;
  error?: string;
  icon?: string;
  secureToggle?: boolean;
  className?: string;
}

export function UIInput({ label, error, icon, secureToggle, className, style, ...rest }: Props) {
  const t = useTarisTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  return (
    <View className={cx('gap-1.5', className)}>
      <Text className={cx(type.micro, 'uppercase text-text-lo')}>{label}</Text>
      <View
        className={cx(
          'flex-row items-center gap-2 rounded-2xl border px-4 bg-surface',
          focused ? 'border-primary' : error ? 'border-offline' : 'border-outline',
        )}
        style={focused ? { borderWidth: 2, borderColor: t.primary } : undefined}
      >
        {icon ? (
          <MaterialCommunityIcons
            name={icon as never}
            size={20}
            color={focused ? t.primary : t.textDisabled}
          />
        ) : null}
        <TextInput
          {...rest}
          className="flex-1 font-inter text-[16px] text-text-hi py-4"
          placeholderTextColor={t.textDisabled}
          secureTextEntry={secureToggle ? !revealed : rest.secureTextEntry}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
        />
        {secureToggle ? (
          <Pressable
            onPress={() => setRevealed((v) => !v)}
            accessibilityLabel={revealed ? 'Hide password' : 'Show password'}
            accessibilityRole="button"
            hitSlop={10}
            className="p-1"
          >
            <MaterialCommunityIcons
              name={revealed ? 'eye-off' : 'eye'}
              size={22}
              color={t.textSecondary}
            />
          </Pressable>
        ) : null}
      </View>
      {error ? <Text className={cx(type.caption, 'text-offline')}>{error}</Text> : null}
    </View>
  );
}
