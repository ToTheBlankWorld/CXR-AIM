/**
 * Button — gluestack/PanelUI-style: variant (solid gradient / soft / outline
 * / ghost), size scale, icon slots, loading state. Shape/border/background
 * live on the outer glow container so outlines render as clean rounded
 * rects; the inner row is transparent and only carries the tap bloom.
 */
import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { LinearGradient } from 'react-native-linear-gradient';
import { cx, type } from '../tokens';
import { useTarisTheme } from '../../design-system/ThemeProvider';
import { MaterialCommunityIcons } from '../../design-system/primitives/PilssIcons';
import { GlowPressable } from './Glow';

type Variant = 'solid' | 'soft' | 'outline' | 'ghost';
type Size = 'sm' | 'md' | 'lg';

interface Props {
  title: string;
  onPress?: () => void;
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  loadingText?: string;
  disabled?: boolean;
  icon?: string;
  iconRight?: string;
  block?: boolean;
  className?: string;
  accessibilityLabel?: string;
}

const SIZES: Record<Size, { box: string; text: string; icon: number }> = {
  sm: { box: 'h-10 px-4 rounded-xl gap-1.5', text: type.bodySm, icon: 16 },
  md: { box: 'h-[52px] px-6 rounded-2xl gap-2', text: type.label, icon: 20 },
  lg: { box: 'h-[58px] px-7 rounded-2xl gap-2', text: 'font-inter-semi text-[16px] tracking-[0.2px]', icon: 22 },
};

export function UIButton({
  title,
  onPress,
  variant = 'solid',
  size = 'md',
  loading,
  loadingText,
  disabled,
  icon,
  iconRight,
  block,
  className,
  accessibilityLabel,
}: Props) {
  const t = useTarisTheme();
  const sizeCls = SIZES[size];
  const isDisabled = !!disabled || !!loading;

  const skin =
    variant === 'solid'
      ? 'bg-primary'
      : variant === 'soft'
        ? 'bg-primary-soft'
        : variant === 'outline'
          ? 'border border-primary'
          : 'bg-transparent';

  const contentColor = variant === 'solid' ? t.onPrimary : t.primary;
  const content = loading ? (loadingText ?? title) : title;

  // split: shape/height/rounding stay on the glow container; padding/gap on the row
  const sizing = sizeCls.box.split(' ').filter((c) => /^(h-|rounded)/.test(c)).join(' ');
  const row = sizeCls.box.split(' ').filter((c) => !/^(h-|rounded)/.test(c)).join(' ');

  return (
    <GlowPressable
      onPress={onPress}
      disabled={isDisabled}
      containerClassName={cx(sizing, skin, block ? 'w-full self-stretch' : 'self-start', className)}
      contentClassName={cx('h-full flex-row items-center justify-center', block && 'w-full', row, isDisabled && 'opacity-40')}
      accessibilityLabel={accessibilityLabel ?? content}
      accessibilityRole="button"
    >
      {variant === 'solid' ? (
        <LinearGradient
          colors={['rgba(255,255,255,0.16)', 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        />
      ) : null}
      {loading ? (
        <ActivityIndicator size="small" color={contentColor} />
      ) : icon ? (
        <MaterialCommunityIcons name={icon as never} size={sizeCls.icon} color={contentColor} />
      ) : null}
      <Text
        className={cx(sizeCls.text, variant === 'solid' ? 'text-on-primary' : 'text-primary')}
        numberOfLines={1}
      >
        {content}
      </Text>
      {iconRight && !loading ? (
        <MaterialCommunityIcons name={iconRight as never} size={sizeCls.icon} color={contentColor} />
      ) : null}
    </GlowPressable>
  );
}

/**
 * UIChipButton — compact hug-width action chip for trailing slots in list
 * items. Plain Pressable (no glow container) so width is always exactly
 * content + padding — immune to flex-stretch ambiguity.
 */
export function UIChipButton({
  title,
  onPress,
  variant = 'soft',
  loading,
  icon,
  disabled,
}: {
  title: string;
  onPress?: () => void;
  variant?: 'soft' | 'outline' | 'solid';
  loading?: boolean;
  icon?: string;
  disabled?: boolean;
}) {
  const t = useTarisTheme();
  const skin =
    variant === 'solid'
      ? 'bg-primary'
      : variant === 'soft'
        ? 'bg-primary-soft'
        : 'border border-primary';
  const textColor = variant === 'solid' ? t.onPrimary : t.primary;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={title}
      className={cx('h-9 flex-row items-center justify-center gap-1.5 rounded-xl px-3.5', skin)}
      style={({ pressed }) => [{ opacity: pressed || disabled || loading ? 0.55 : 1 }]}
    >
      {loading ? (
        <ActivityIndicator size={14} color={textColor} />
      ) : icon ? (
        <MaterialCommunityIcons name={icon as never} size={15} color={textColor} />
      ) : null}
      <Text className={cx(type.label, 'text-[13px]')} style={{ color: textColor }} numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}
