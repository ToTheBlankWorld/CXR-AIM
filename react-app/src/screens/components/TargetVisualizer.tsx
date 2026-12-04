/**
 * TargetVisualizer — port of components/TargetVisualizer.kt: authoritative
 * geometry rendering. Letterbox-fits widthMm/heightMm (safe default 500mm).
 *
 * When a rectified target photo is supplied (the workstation's upright
 * "Target" view) it is drawn as the background and the schematic regions are
 * skipped, because the photo already carries the printed target. On that
 * photo shot holes are placed with the warped image pixels (`x_warped` /
 * `y_warped`), which is the same space the workstation's "Adjusted View"
 * paints; calibrated millimetres are only used by the schematic fallback.
 *
 * Polygon regions: fill primary@20% + outline stroke 2. Rect scoring
 * regions: outline stroke 2. Bullseye rings: primary@55% stroke 2,
 * largest→smallest + center dot r3. Shots (warped px over the photo,
 * top-left origin mm on the schematic) use
 * screen-relative markers sized from the rendered target width so a tight
 * group stays readable on a narrow portrait target: valid secondary dot;
 * latest primary dot + ring + halo@25%; invalid error ring. Fallback
 * (no geometry) = ShotPlot.
 */
import React from 'react';
import Svg, { Circle, Polygon, Rect } from 'react-native-svg';
import { Image, StyleSheet, View } from 'react-native';
import { useTarisTheme } from '../../design-system/ThemeProvider';
import { ShotDto, TargetDefinitionDto } from '../../services/models';
import { ShotPlot } from './ShotPlot';

interface TargetVisualizerProps {
  geometry: TargetDefinitionDto;
  shots: ShotDto[];
  /** Cap the rendered height so the preview can sit inside a dashboard card. */
  maxHeight?: number;
  /**
   * Perspective-rectified target photo (the workstation's "Target" view).
   * When it loads, it becomes the background and the printed regions are not
   * redrawn; shot holes are overlaid from the warped image pixels.
   */
  imageUrl?: string | null;
}

function withAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function TargetVisualizer({ geometry, shots, maxHeight, imageUrl }: TargetVisualizerProps) {
  const t = useTarisTheme();
  const [containerW, setContainerW] = React.useState(0);
  const [imageFailed, setImageFailed] = React.useState(false);
  // Natural pixel size of the rectified photo. The photo is a fixed-size warp
  // of the whole blueprint frame (cardboard margin included), so shot holes
  // must be placed with `x_warped`/`y_warped` normalised to this size — the
  // millimetre coordinates are a different space and drift away from the
  // printed holes near the frame edges.
  const [imageSize, setImageSize] = React.useState<{ width: number; height: number } | null>(null);
  // The photo is rewritten on every shot and re-fetched with a new cache
  // buster. Swapping the source immediately makes the card flash blank while
  // the new bitmap decodes, so keep the current photo on screen until the
  // incoming one has loaded.
  const [shownUri, setShownUri] = React.useState<string | null>(null);
  const [pendingUri, setPendingUri] = React.useState<string | null>(null);
  const shownBaseRef = React.useRef<string | null>(null);
  const imageBase = imageUrl ? imageUrl.split('?')[0] : null;

  React.useEffect(() => {
    setImageFailed(false);
    setImageSize(null);
    shownBaseRef.current = null;
    setShownUri(null);
    setPendingUri(null);
  }, [imageBase]);

  React.useEffect(() => {
    if (!imageUrl) {
      setShownUri(null);
      setPendingUri(null);
      return;
    }
    if (shownBaseRef.current !== imageBase) {
      // A different photo (session switch or recaptured baseline) — swap now.
      shownBaseRef.current = imageBase;
      setShownUri(imageUrl);
      setPendingUri(null);
      return;
    }
    // Same photo file with a fresh cache buster — preload before swapping.
    setPendingUri(imageUrl);
  }, [imageUrl, imageBase]);

  // Safety net: if the hidden loader never reports (rare decoder hiccup), take
  // the new photo anyway rather than pinning a stale one forever.
  React.useEffect(() => {
    if (!pendingUri) return;
    const timer = setTimeout(() => {
      setShownUri(pendingUri);
      setPendingUri(null);
    }, 3000);
    return () => clearTimeout(timer);
  }, [pendingUri]);

  React.useEffect(() => {
    if (!imageBase) return;
    let cancelled = false;
    Image.getSize(
      imageBase,
      (w, h) => {
        if (!cancelled && w > 0 && h > 0) setImageSize({ width: w, height: h });
      },
      () => {
        // onLoad still supplies the size; a failed pre-flight is harmless.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [imageBase]);

  const onLayout = (e: { nativeEvent: { layout: { width: number } } }) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && Math.abs(w - containerW) > 1) setContainerW(w);
  };

  const widthMm = geometry.width_mm && geometry.width_mm > 0 ? geometry.width_mm : 500;
  const heightMm = geometry.height_mm && geometry.height_mm > 0 ? geometry.height_mm : 500;
  const aspect = widthMm / heightMm;

  // Target configs may omit empty collections (`polygon_regions` is absent
  // from every shipped target file), so never assume the arrays exist.
  const polygonRegions = geometry.polygon_regions ?? [];
  const scoringRegions = geometry.scoring_regions ?? [];
  const bullseyes = geometry.bullseyes ?? [];

  const width = containerW;
  const naturalHeight = width / aspect;
  const height = maxHeight ? Math.min(naturalHeight, maxHeight) : naturalHeight;
  const renderedWidth = height * aspect;
  const scale = renderedWidth / widthMm;
  const latestId = shots.length > 0 ? shots[shots.length - 1].id : null;
  const showImage = Boolean(imageUrl) && !imageFailed;
  const imageW = imageSize?.width ?? 0;
  const imageH = imageSize?.height ?? 0;
  const useImageSpace = showImage && imageW > 0 && imageH > 0;

  /**
   * Shot hole centre in rendered pixels. Over the rectified photo the
   * authoritative coordinates are the warped image pixels (exactly what the
   * workstation's "Adjusted View" draws); only the schematic fallback uses
   * calibrated millimetres. Never mix the two spaces — a missing warped
   * coordinate is skipped rather than plotted at a wrong place.
   */
  const shotPoint = (shot: ShotDto): { x: number; y: number } | null => {
    if (useImageSpace) {
      const wx = shot.x_warped;
      const wy = shot.y_warped;
      if (typeof wx !== 'number' || typeof wy !== 'number' || !Number.isFinite(wx) || !Number.isFinite(wy)) {
        return null;
      }
      // A fix outside the warp canvas is a bad detection (the backend falls
      // back to a null fix for these), not a hole: drawing it would put the
      // marker off-card, or wrap it onto an unrelated part of the paper.
      const padX = imageW * 0.02;
      const padY = imageH * 0.02;
      if (wx < -padX || wx > imageW + padX || wy < -padY || wy > imageH + padY) return null;
      return { x: (wx / imageW) * renderedWidth, y: (wy / imageH) * height };
    }
    if (typeof shot.x_calibrated !== 'number' || typeof shot.y_calibrated !== 'number') return null;
    return { x: shot.x_calibrated * scale, y: shot.y_calibrated * scale };
  };

  // Marker sizes are screen-relative, not fixed pixels. A narrow portrait
  // target (≈150–220 dp wide) with fixed r=5.5/r=9/ring 15/halo 21 markers
  // draws a tight shot group as one unreadable blob.
  const unit = renderedWidth > 0 ? renderedWidth / 100 : 1; // 1% of target width
  const shotR = Math.max(1.8, Math.min(3.2, unit * 1.1));
  const latestR = shotR * 1.4;
  const ringR = shotR * 2.2;
  const haloR = shotR * 3;
  const strokeW = Math.max(1, Math.min(2.5, unit * 0.55));

  const a11y = `Target visualization showing ${shots.length} shots on a ${widthMm} by ${heightMm} millimeter target${
    shots.length > 0
      ? `. Latest shot at ${shots[shots.length - 1].x_calibrated ?? '?'} x and ${shots[shots.length - 1].y_calibrated ?? '?'} y millimeters`
      : ''
  }`;

  return (
    <View style={styles.wrap} onLayout={onLayout}>
      {containerW > 0 ? (
        <View style={[styles.frame, { width: renderedWidth, height }]}>
          {showImage ? (
            <Image
              source={{ uri: shownUri ?? (imageUrl as string) }}
              style={StyleSheet.absoluteFill}
              resizeMode="stretch"
              onLoad={(e) => {
                const src = e.nativeEvent?.source;
                if (src && src.width > 0 && src.height > 0) {
                  setImageSize({ width: src.width, height: src.height });
                }
              }}
              onError={() => setImageFailed(true)}
              accessibilityLabel="Rectified target image"
            />
          ) : null}
          {pendingUri ? (
            // Hidden preloader: the visible photo keeps the last decoded frame
            // until this one is ready, so a shot never blanks the card.
            <Image
              source={{ uri: pendingUri }}
              style={[StyleSheet.absoluteFill, styles.preload]}
              pointerEvents="none"
              onLoad={(e) => {
                const src = e.nativeEvent?.source;
                if (src && src.width > 0 && src.height > 0) {
                  setImageSize({ width: src.width, height: src.height });
                }
                setShownUri(pendingUri);
                setPendingUri(null);
              }}
              onError={() => setPendingUri(null)}
            />
          ) : null}
          <Svg width={renderedWidth} height={height} accessibilityLabel={a11y}>
            {/* The rectified photo already carries the printed target, so the
                schematic regions are only drawn when the photo is absent. */}
            {!showImage ? (
              <>
                {polygonRegions.map((region) => (
                  <Polygon
                    key={region.id}
                    points={(region.polygon_mm ?? [])
                      .map((p) => `${(p[0] * scale).toFixed(2)},${(p[1] * scale).toFixed(2)}`)
                      .join(' ')}
                    fill={withAlpha(t.primary, 0.2)}
                    stroke={t.primary}
                    strokeWidth={2}
                  />
                ))}
                {scoringRegions.map((region) => (
                  <Rect
                    key={region.id}
                    x={Math.min(region.x_min_mm, region.x_max_mm) * scale}
                    y={Math.min(region.y_min_mm, region.y_max_mm) * scale}
                    width={Math.abs(region.x_max_mm - region.x_min_mm) * scale}
                    height={Math.abs(region.y_max_mm - region.y_min_mm) * scale}
                    fill="none"
                    stroke={t.primary}
                    strokeWidth={2}
                  />
                ))}
                {bullseyes.map((bullseye) => {
                  const rings = [...(bullseye.rings ?? [])].sort((a, b) => b.outer_radius_mm - a.outer_radius_mm);
                  const cx = bullseye.center_x_mm * scale;
                  const cy = bullseye.center_y_mm * scale;
                  return (
                    <React.Fragment key={bullseye.id}>
                      {rings.map((ring) => (
                        <Circle
                          key={`${bullseye.id}_${ring.value}`}
                          cx={cx}
                          cy={cy}
                          r={ring.outer_radius_mm * scale}
                          fill="none"
                          stroke={withAlpha(t.primary, 0.55)}
                          strokeWidth={2}
                        />
                      ))}
                      <Circle cx={cx} cy={cy} r={3} fill={withAlpha(t.primary, 0.55)} />
                    </React.Fragment>
                  );
                })}
              </>
            ) : null}
            {/* shots — warped image pixels over the real target, mm on the schematic */}
            {shots.map((shot) => {
              const point = shotPoint(shot);
              if (!point) return null;
              const cx = point.x;
              const cy = point.y;
              if (shot.id === latestId && shot.is_valid) {
                return (
                  <React.Fragment key={shot.id}>
                    <Circle cx={cx} cy={cy} r={haloR} fill={withAlpha(t.primary, 0.25)} />
                    <Circle cx={cx} cy={cy} r={latestR} fill={t.primary} />
                    <Circle cx={cx} cy={cy} r={ringR} fill="none" stroke={t.primary} strokeWidth={strokeW} />
                  </React.Fragment>
                );
              }
              if (!shot.is_valid) {
                return (
                  <Circle
                    key={shot.id}
                    cx={cx}
                    cy={cy}
                    r={shotR}
                    fill="none"
                    stroke={t.semantic.error}
                    strokeWidth={Math.max(1.5, strokeW)}
                  />
                );
              }
              return (
                <Circle
                  key={shot.id}
                  cx={cx}
                  cy={cy}
                  r={shotR}
                  fill={t.statusColors.online}
                  stroke="rgba(0,0,0,0.45)"
                  strokeWidth={1}
                />
              );
            })}
          </Svg>
        </View>
      ) : null}
    </View>
  );
}

/** Chooses TargetVisualizer when geometry exists, ShotPlot otherwise. */
export function TargetOrPlot({
  geometry,
  shots,
  maxHeight,
  imageUrl,
}: {
  geometry: TargetDefinitionDto | null;
  shots: ShotDto[];
  maxHeight?: number;
  imageUrl?: string | null;
}) {
  if (geometry) {
    return <TargetVisualizer geometry={geometry} shots={shots} maxHeight={maxHeight} imageUrl={imageUrl} />;
  }
  return <ShotPlot shots={shots} />;
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    alignItems: 'center',
  },
  frame: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  preload: {
    opacity: 0,
  },
});
