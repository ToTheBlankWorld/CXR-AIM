/**
 * Surfaces — Card, Badge, StatTile, ListItem, Section, EmptyState.
 * gluestack/PanelUI-flavoured: rounded-2xl, hairline ring, soft tints,
 * leading icon tiles, uppercase overline headers.
 */
import React from 'react';
import { Text, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'react-native-linear-gradient';
import { cx, type } from '../tokens';
import { useTarisTheme } from '../../design-system/ThemeProvider';
import { MaterialCommunityIcons } from '../../design-system/primitives/PilssIcons';
import { GlowPressable, PulsingDot } from './Glow';

// ---------------------------------------------------------------------------
// Card
// ---------------------------------------------------------------------------

export function UICard({
  children,
  className,
  accent,
  style,
}: {
  children: React.ReactNode;
  className?: string;
  accent?: boolean;
  style?: ViewStyle;
}) {
  const t = useTarisTheme();
  return (
    <View
      className={cx(
        'rounded-3xl bg-surface border border-outline-soft p-5 gap-2',
        className,
      )}
      style={style}
    >
      {accent ? (
        <View
          className="absolute left-[7px] top-3 bottom-3 w-[2px] rounded-full"
          style={{ backgroundColor: t.primary }}
        />
      ) : null}
      {children}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Badge — status pill with soft tint + dot
// ---------------------------------------------------------------------------

export type UIStatusTone = 'online' | 'connecting' | 'offline' | 'stale' | 'pending';

const TONE_MAP: Record<UIStatusTone, { bg: string; dot: string; text: string }> = {
  online: { bg: 'bg-online-soft', dot: 'bg-online', text: 'text-online' },
  connecting: { bg: 'bg-connecting-soft', dot: 'bg-connecting', text: 'text-connecting' },
  offline: { bg: 'bg-offline-soft', dot: 'bg-offline', text: 'text-offline' },
  stale: { bg: 'bg-stale-soft', dot: 'bg-stale', text: 'text-stale' },
  pending: { bg: 'bg-primary-soft', dot: 'bg-text-dim', text: 'text-text-lo' },
};

export function UIBadge({
  label,
  tone = 'pending',
  className,
}: {
  label: string;
  tone?: UIStatusTone;
  className?: string;
}) {
  const t = useTarisTheme();
  const toneCls = TONE_MAP[tone];
  const dotColors: Record<UIStatusTone, string> = {
    online: t.statusColors.online,
    connecting: t.statusColors.connecting,
    offline: t.statusColors.offline,
    stale: t.statusColors.stale,
    pending: t.textDisabled,
  };
  return (
    <View className={cx('flex-row items-center rounded-full px-3 py-1.5 self-start', toneCls.bg, className)}>
      <PulsingDot
        color={dotColors[tone]}
        size={7}
        glow={tone === 'online' || tone === 'connecting'}
      />
      <Text className={cx(type.micro, 'uppercase', toneCls.text, 'ml-1')}>{label}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Avatar — gradient initial tile
// ---------------------------------------------------------------------------

export function UIAvatar({ initials, size = 44 }: { initials: string; size?: number }) {
  const t = useTarisTheme();
  return (
    <View
      className="rounded-2xl overflow-hidden items-center justify-center"
      style={{ width: size, height: size }}
    >
      <LinearGradient
        colors={[t.primary, t.primaryPressed]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
      />
      <Text className={cx(type.label, 'text-on-primary')}>{initials.toUpperCase()}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// IconTile — soft rounded icon container used by ListItems / StatTiles
// ---------------------------------------------------------------------------

export function UIIconTile({
  icon,
  tone = 'primary',
  size = 44,
}: {
  icon: string;
  tone?: 'primary' | 'online' | 'stale' | 'offline' | 'muted';
  size?: number;
}) {
  const t = useTarisTheme();
  const tints: Record<string, { bg: string; fg: string }> = {
    primary: { bg: 'bg-primary-soft', fg: t.primary },
    online: { bg: 'bg-online-soft', fg: t.statusColors.online },
    stale: { bg: 'bg-stale-soft', fg: t.statusColors.stale },
    offline: { bg: 'bg-offline-soft', fg: t.statusColors.offline },
    muted: { bg: 'bg-surface-2', fg: t.textDisabled },
  };
  const tint = tints[tone];
  return (
    <View
      className={cx('rounded-2xl items-center justify-center', tint.bg)}
      style={{ width: size, height: size }}
    >
      <MaterialCommunityIcons name={icon as never} size={size * 0.5} color={tint.fg} />
    </View>
  );
}

// ---------------------------------------------------------------------------
// StatTile — icon + monospace metric + label (home/live dashboards)
// ---------------------------------------------------------------------------

export function UIStatTile({
  icon,
  label,
  value,
  tone = 'primary',
  className,
}: {
  icon: string;
  label: string;
  value: string;
  tone?: 'primary' | 'online' | 'stale' | 'offline';
  className?: string;
}) {
  const t = useTarisTheme();
  const tones: Record<string, string> = {
    primary: t.primary,
    online: t.statusColors.online,
    stale: t.statusColors.stale,
    offline: t.statusColors.offline,
  };
  const color = tones[tone];
  return (
    <View className={cx('flex-1 rounded-3xl bg-surface border border-outline-soft p-4 gap-1', className)}>
      <MaterialCommunityIcons name={icon as never} size={22} color={color} />
      <Text className={cx(type.metricMd)} style={{ color }}>
        {value}
      </Text>
      <Text className={cx(type.overline, 'uppercase text-text-lo')}>{label}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// ListItem — icon tile + title/subtitle + trailing
// ---------------------------------------------------------------------------

export function UIListItem({
  icon,
  title,
  subtitle,
  trailing,
  onPress,
  iconTone = 'primary',
  className,
}: {
  icon?: string;
  title: string;
  subtitle?: string;
  trailing?: React.ReactNode;
  onPress?: () => void;
  iconTone?: 'primary' | 'online' | 'stale' | 'offline' | 'muted';
  className?: string;
}) {
  const body = (
    <>
      {icon ? <UIIconTile icon={icon} tone={iconTone} /> : null}
      <View className="flex-1 gap-0.5">
        <Text className={cx(type.bodySm, 'font-inter-semi text-text-hi')} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text className={cx(type.caption, 'text-text-lo')} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ? <View className="flex-shrink-0">{trailing}</View> : null}
    </>
  );

  if (onPress) {
    return (
      <GlowPressable
        onPress={onPress}
        containerClassName={cx('rounded-3xl bg-surface border border-outline-soft', className)}
        contentClassName="flex-row items-center gap-3 p-4"
      >
        {body}
      </GlowPressable>
    );
  }

  return (
    <View
      className={cx(
        'flex-row items-center gap-3 rounded-3xl bg-surface border border-outline-soft p-4',
        className,
      )}
    >
      {body}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Section — uppercase overline header with optional trailing
// ---------------------------------------------------------------------------

export function UISection({
  title,
  trailing,
  className,
}: {
  title: string;
  trailing?: React.ReactNode;
  className?: string;
}) {
  return (
    <View className={cx('flex-row items-center justify-between mb-3 mt-6', className)}>
      <Text className={cx(type.overline, 'uppercase text-text-lo')}>{title}</Text>
      {trailing}
    </View>
  );
}

// ---------------------------------------------------------------------------
// StatusPill — full-width dot + label row (accessibility: color + text)
// ---------------------------------------------------------------------------

export function UIStatusPill({
  label,
  status,
  className,
}: {
  label: string;
  status: 'online' | 'connecting' | 'offline' | 'stale' | 'pending';
  className?: string;
}) {
  const toneCls = TONE_MAP[status];
  return (
    <View className={cx('flex-row items-center gap-2 px-1', className)}>
      <View className={cx('w-2.5 h-2.5 rounded-full', toneCls.dot)} />
      <Text className={cx(type.label, 'text-text-hi')}>
        {label} {status}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// KeyRow — label/value row used by detail cards
// ---------------------------------------------------------------------------

export function UIKeyRow({
  label,
  value,
  mono,
  trailing,
}: {
  label: string;
  value?: string;
  mono?: boolean;
  trailing?: React.ReactNode;
}) {
  return (
    <View className="flex-row items-center justify-between py-1">
      <Text className={cx(type.micro, 'uppercase text-text-lo')}>{label}</Text>
      <View className="flex-row items-center gap-2 flex-shrink">
        {trailing}
        {value ? (
          <Text
            className={
              mono
                ? cx(type.metricSm, 'text-text-hi')
                : cx(type.bodySm, 'text-text-hi')
            }
            numberOfLines={1}
          >
            {value}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// EmptyState — icon + title + message
// ---------------------------------------------------------------------------

export function UIEmptyState({
  icon,
  title,
  message,
  className,
}: {
  icon: string;
  title: string;
  message?: string;
  className?: string;
}) {
  return (
    <View className={cx('items-center gap-2 py-10 px-6', className)}>
      <UIIconTile icon={icon} tone="muted" size={56} />
      <Text className={cx(type.subtitle, 'text-text-hi text-center')}>{title}</Text>
      {message ? <Text className={cx(type.caption, 'text-text-lo text-center')}>{message}</Text> : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Skeleton — shimmering placeholder row
// ---------------------------------------------------------------------------

export function UISkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <View className="gap-2">
      {Array.from({ length: Math.min(rows, 6) }, (_, i) => (
        <View key={i} className="h-14 rounded-3xl bg-surface-2 border border-outline-soft" />
      ))}
    </View>
  );
}
