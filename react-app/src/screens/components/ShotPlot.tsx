/**
 * ShotPlot — fallback scatter used only when no target geometry is available.
 * Backend `x_calibrated`/`y_calibrated` are millimetres from the target's
 * TOP-LEFT corner, so the auto-fitted bounds map them straight into the
 * rounded frame (stroke 3, radius 24, 8px inset) with crosshair axes
 * (outline @75%, stroke 2). Markers scale with the plot size: valid filled
 * secondary, latest filled primary + ring, invalid error ring.
 */
import React from 'react';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import { StyleSheet, View } from 'react-native';
import { useTarisTheme } from '../../design-system/ThemeProvider';
import { ShotDto } from '../../services/models';

interface ShotPlotProps {
  shots: ShotDto[];
}

function withAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function ShotPlot({ shots }: ShotPlotProps) {
  const t = useTarisTheme();
  const [size, setSize] = React.useState(0);
  const onLayout = (e: { nativeEvent: { layout: { width: number } } }) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && Math.abs(w - size) > 1) setSize(w);
  };

  const plotted = shots.filter((s) => typeof s.x_calibrated === 'number' && typeof s.y_calibrated === 'number');
  const latestId = plotted.length > 0 ? plotted[plotted.length - 1].id : null;

  // Backend shot coordinates are millimetres from the target's TOP-LEFT
  // corner, not from its centre. Auto-fit the bounds so this fallback plot
  // (shown only when no target geometry is available) places shots at the
  // right spot instead of mirroring them around a centre origin. One extent
  // drives both axes so the group keeps its shape in the square plot.
  const extent =
    Math.max(100, ...plotted.map((s) => s.x_calibrated ?? 0), ...plotted.map((s) => s.y_calibrated ?? 0)) * 1.12;

  const inset = 8;
  const half = size / 2;
  const inner = size - inset * 2;
  const toPx = (v: number) => inset + (v / extent) * inner;
  const shotR = Math.max(2.5, Math.min(5, size * 0.02));

  if (size <= 0) {
    return <View style={styles.square} onLayout={onLayout} />;
  }

  return (
    <View style={styles.square} onLayout={onLayout}>
      <Svg
        width={size}
        height={size}
        accessibilityLabel={`Shot position plot with ${plotted.length} plotted shots in millimeters from target center`}
      >
      <Rect
        x={inset}
        y={inset}
        width={size - inset * 2}
        height={size - inset * 2}
        rx={24}
        fill="none"
        stroke={t.outline}
        strokeWidth={3}
      />
      <Line x1={inset} y1={half} x2={size - inset} y2={half} stroke={withAlpha(t.outline, 0.75)} strokeWidth={2} />
      <Line x1={half} y1={inset} x2={half} y2={size - inset} stroke={withAlpha(t.outline, 0.75)} strokeWidth={2} />
      {plotted.map((shot) => {
        const cx = toPx(shot.x_calibrated ?? 0);
        const cy = toPx(shot.y_calibrated ?? 0);
        if (shot.id === latestId && shot.is_valid) {
          return (
            <React.Fragment key={shot.id}>
              <Circle cx={cx} cy={cy} r={shotR * 1.4} fill={t.primary} />
              <Circle cx={cx} cy={cy} r={shotR * 2.2} fill="none" stroke={t.primary} strokeWidth={2} />
            </React.Fragment>
          );
        }
        if (!shot.is_valid) {
          return <Circle key={shot.id} cx={cx} cy={cy} r={shotR} fill="none" stroke={t.semantic.error} strokeWidth={2} />;
        }
        return <Circle key={shot.id} cx={cx} cy={cy} r={shotR} fill={t.statusColors.online} />;
      })}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  square: {
    width: '100%',
    aspectRatio: 1,
    alignSelf: 'center',
  },
});
