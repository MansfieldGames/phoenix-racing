import { useMemo } from 'react';
import { PIT_BOX_T, PIT_ENTRY_START_T, PIT_EXIT_T } from '../game/pitStop';
import { getTrackAnalysis, getUpcomingCorner, type TrackCorner } from '../game/trackAnalysis';
import { getBakedTrack, sampleTrackAt } from '../game/tracks';
import type { RacerTelemetry } from '../game/types';

export type MinimapViewMode = 'full' | 'radar';

interface TrackMinimapProps {
  trackId: string;
  racers?: RacerTelemetry[];
  focusedDriverId?: string | null;
  width?: number;
  height?: number;
  strokeColor?: string;
  mode?: MinimapViewMode;
  showCorners?: boolean;
  showSectors?: boolean;
  showPositionTags?: boolean;
  yellowSector?: 1 | 2 | 3 | null;
}

const SECTOR_TS = [0.38, 0.71];

function severityColor(severity: TrackCorner['severity'], isNext: boolean): string {
  if (isNext) return '#FBBF24';
  if (severity === 'hairpin') return '#EF4444';
  if (severity === 'medium') return '#F97316';
  return '#A8A29E';
}

export default function TrackMinimap({
  trackId,
  racers = [],
  focusedDriverId = null,
  width = 168,
  height = 136,
  strokeColor = '#78716C',
  mode = 'full',
  showCorners = false,
  showSectors = false,
  showPositionTags = false,
  yellowSector = null,
}: TrackMinimapProps) {
  const projected = useMemo(() => {
    const baked = getBakedTrack(trackId);
    const analysis = getTrackAnalysis(trackId);
    const pad = showCorners ? 20 : 14;
    const spanX = Math.max(1, baked.maxX - baked.minX);
    const spanZ = Math.max(1, baked.maxZ - baked.minZ);
    const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanZ);
    const offsetX = (width - spanX * scale) * 0.5 - baked.minX * scale;
    const offsetY = (height - spanZ * scale) * 0.5 - baked.minZ * scale;

    const toX = (x: number) => x * scale + offsetX;
    const toY = (z: number) => z * scale + offsetY;

    const step = 3;
    const pts: string[] = [];
    for (let i = 0; i < baked.samples.length; i += step) {
      const s = baked.samples[i];
      pts.push(`${toX(s.x).toFixed(1)},${toY(s.z).toFixed(1)}`);
    }

    const startIdx = Math.floor(0.05 * baked.samples.length);
    const startPt = baked.samples[startIdx];
    const startX = toX(startPt.x);
    const startY = toY(startPt.z);
    // Perpendicular finish line segment across track ribbon
    const finishHalf = 6.5;
    const startLine = {
      x1: startX - startPt.nx * finishHalf,
      y1: startY - startPt.nz * finishHalf,
      x2: startX + startPt.nx * finishHalf,
      y2: startY + startPt.nz * finishHalf,
    };

    const sectorLines = SECTOR_TS.map((st, idx) => {
      const s = baked.samples[Math.floor(st * baked.samples.length) % baked.samples.length];
      const sx = toX(s.x);
      const sy = toY(s.z);
      const half = 4.6;
      return {
        label: `S${idx + 2}`,
        x1: sx - s.nx * half,
        y1: sy - s.nz * half,
        x2: sx + s.nx * half,
        y2: sy + s.nz * half,
      };
    });

    const cornerArcs = analysis.cornerSegments.map((seg, idx) => {
      const dPts = seg.sampleIndices.map((si) => {
        const s = baked.samples[si];
        return `${toX(s.x).toFixed(1)},${toY(s.z).toFixed(1)}`;
      });
      return {
        key: `seg-${idx}`,
        severity: seg.severity,
        d: `M ${dPts.join(' L ')}`,
      };
    });

    // Place corner number callouts cleanly on the outside of each corner
    const cornerMarkers = analysis.corners.map((c) => {
      const cx = toX(c.x);
      const cy = toY(c.z);
      // Right turn curves toward +n, so outside is -n; Left turn curves toward -n, so outside is +n
      const outSign = c.direction === 'R' ? -1 : 1;
      const labelDist = 11.5;
      const rawLx = cx + c.nx * outSign * labelDist;
      const rawLy = cy + c.nz * outSign * labelDist;
      return {
        ...c,
        cx,
        cy,
        lx: Math.max(10, Math.min(width - 10, rawLx)),
        ly: Math.max(10, Math.min(height - 10, rawLy)),
      };
    });

    // Pit lane bypass arc along left shoulder of main straight + Pit Box marker
    const pitSpan = ((PIT_EXIT_T - PIT_ENTRY_START_T) % 1 + 1) % 1;
    const pitPts: string[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = (PIT_ENTRY_START_T + (i / 8) * pitSpan) % 1;
      const p = sampleTrackAt(baked, t);
      const px = toX(p.x) - p.nx * 5.2;
      const py = toY(p.z) - p.nz * 5.2;
      pitPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
    }
    const pitBoxSample = sampleTrackAt(baked, PIT_BOX_T);
    const pitBoxMarker = {
      x: toX(pitBoxSample.x) - pitBoxSample.nx * 6.5,
      y: toY(pitBoxSample.z) - pitBoxSample.nz * 6.5,
    };

    // Precompute SVG ribbon paths per sector (S1, S2, S3) for live Yellow Flag caution highlighting
    const buildSectorArc = (startShifted: number, endShifted: number) => {
      const segs = 28;
      const sPts: string[] = [];
      for (let i = 0; i <= segs; i++) {
        const shifted = startShifted + (i / segs) * (endShifted - startShifted);
        const t = (shifted + 0.05) % 1;
        const sp = sampleTrackAt(baked, t);
        sPts.push(`${toX(sp.x).toFixed(1)},${toY(sp.z).toFixed(1)}`);
      }
      return `M ${sPts.join(' L ')}`;
    };
    const sectorPaths: Record<1 | 2 | 3, string> = {
      1: buildSectorArc(0, 0.333),
      2: buildSectorArc(0.333, 0.666),
      3: buildSectorArc(0.666, 1.0),
    };

    return {
      pathD: `M ${pts.join(' L ')} Z`,
      pitPathD: `M ${pitPts.join(' L ')}`,
      pitBoxMarker,
      sectorPaths,
      startX,
      startY,
      startLine,
      sectorLines,
      cornerArcs,
      cornerMarkers,
      toX,
      toY,
    };
  }, [trackId, width, height, showCorners]);

  const focusedRacer = useMemo(() => {
    if (racers.length === 0) return null;
    if (focusedDriverId) {
      return racers.find((r) => r.id === focusedDriverId) ?? racers.find((r) => r.isLocal) ?? racers[0];
    }
    return racers.find((r) => r.isLocal) ?? racers[0];
  }, [racers, focusedDriverId]);

  const upcomingCorner = useMemo(() => {
    if (!showCorners || !focusedRacer) return null;
    return getUpcomingCorner(trackId, focusedRacer.trackT);
  }, [showCorners, trackId, focusedRacer]);

  // Order racers so focused/local driver always renders cleanly on top
  const orderedRacers = useMemo(() => {
    return [...racers].sort((a, b) => {
      const aFocus = a.id === focusedRacer?.id ? 1 : 0;
      const bFocus = b.id === focusedRacer?.id ? 1 : 0;
      if (aFocus !== bFocus) return aFocus - bFocus;
      return b.position - a.position;
    });
  }, [racers, focusedRacer]);

  // Dynamic Corner Radar transform: zoom 2.35x around focused racer and rotate map so player heads UP
  const isRadar = mode === 'radar' && Boolean(focusedRacer);
  let radarTransform: string | undefined;
  let radarRotationDeg = 0;

  if (isRadar && focusedRacer) {
    const fx = projected.toX(focusedRacer.x);
    const fy = projected.toY(focusedRacer.z);
    // In SVG (+X right, +Y down), heading angle in world (fwdX = sin h, fwdZ = cos h)
    // points along (sin h, cos h). To rotate that vector to point UP (0, -1):
    // angle_to_up = heading - PI -> in degrees: (heading * 180) / PI - 180
    radarRotationDeg = (focusedRacer.heading * 180) / Math.PI - 180;
    const zoom = 2.35;
    const cx = width * 0.5;
    const cy = height * 0.62; // Place player slightly lower-center to maximize look-ahead visibility
    radarTransform = `translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${zoom}) rotate(${radarRotationDeg.toFixed(1)}) translate(${(-fx).toFixed(1)}, ${(-fy).toFixed(1)})`;
  }

  const clipId = `minimap-clip-${trackId}-${mode}-${width}x${height}`;
  const markerScale = isRadar ? 0.52 : 1;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="block overflow-hidden"
      aria-label={isRadar ? 'Dynamic corner radar minimap' : 'Circuit minimap'}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="0" width={width} height={height} rx="3" />
        </clipPath>
      </defs>

      {/* Subtle radar range rings when in dynamic Corner Radar mode */}
      {isRadar && (
        <g aria-hidden="true" opacity="0.22">
          <circle
            cx={width * 0.5}
            cy={height * 0.62}
            r={Math.min(width, height) * 0.28}
            fill="none"
            stroke="#F97316"
            strokeWidth="0.9"
            strokeDasharray="3 3"
          />
          <circle
            cx={width * 0.5}
            cy={height * 0.62}
            r={Math.min(width, height) * 0.52}
            fill="none"
            stroke="#A8A29E"
            strokeWidth="0.7"
            strokeDasharray="2 4"
          />
        </g>
      )}

      <g clipPath={`url(#${clipId})`}>
        <g transform={radarTransform}>
          {/* Track outer casing for dark contrast */}
          <path
            d={projected.pathD}
            fill="none"
            stroke="rgba(9, 7, 8, 0.94)"
            strokeWidth={isRadar ? 6.4 : 7.6}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {/* Base asphalt ribbon */}
          <path
            d={projected.pathD}
            fill="none"
            stroke={strokeColor}
            strokeWidth={isRadar ? 3.2 : 3.6}
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Color-coded Corner Braking & Apex Zones */}
          {showCorners &&
            projected.cornerArcs.map((arc) => (
              <path
                key={arc.key}
                d={arc.d}
                fill="none"
                stroke={arc.severity === 'hairpin' ? '#EF4444' : '#F59E0B'}
                strokeWidth={isRadar ? 3.3 : 3.6}
                strokeLinejoin="round"
                strokeLinecap="round"
                opacity="0.92"
              />
            ))}

          {/* Live Yellow Flag Caution Sector Highlight */}
          {yellowSector !== null && (
            <path
              d={projected.sectorPaths[yellowSector]}
              fill="none"
              stroke="#FACC15"
              strokeWidth={isRadar ? 4.4 : 4.8}
              strokeLinejoin="round"
              strokeLinecap="round"
              opacity="0.95"
            />
          )}

          {/* Pit Lane Bypass & Pit Box P Marker */}
          {showSectors && (
            <g>
              <path
                d={projected.pitPathD}
                fill="none"
                stroke="#F59E0B"
                strokeWidth={isRadar ? 1.8 : 2.1}
                strokeDasharray="2.5 2"
                strokeLinecap="round"
                opacity="0.9"
              />
              <circle
                cx={projected.pitBoxMarker.x}
                cy={projected.pitBoxMarker.y}
                r={4.2 * markerScale}
                fill="#110D0E"
                stroke="#F59E0B"
                strokeWidth={1.1 * markerScale}
              />
              <text
                x={projected.pitBoxMarker.x}
                y={projected.pitBoxMarker.y + 0.5 * markerScale}
                textAnchor="middle"
                dominantBaseline="central"
                fill="#FBBF24"
                fontSize={5.8 * markerScale}
                fontWeight="800"
                fontFamily="JetBrains Mono, monospace"
                transform={
                  isRadar
                    ? `rotate(${(-radarRotationDeg).toFixed(1)}, ${projected.pitBoxMarker.x.toFixed(1)}, ${projected.pitBoxMarker.y.toFixed(1)})`
                    : undefined
                }
              >
                P
              </text>
            </g>
          )}

          {/* Sector Divider Ticks (S2, S3) */}
          {showSectors &&
            projected.sectorLines.map((sec) => (
              <line
                key={sec.label}
                x1={sec.x1}
                y1={sec.y1}
                x2={sec.x2}
                y2={sec.y2}
                stroke="#A8A29E"
                strokeWidth={1.3 * markerScale}
                opacity="0.75"
              />
            ))}

          {/* Start / Finish Checkered Line */}
          <line
            x1={projected.startLine.x1}
            y1={projected.startLine.y1}
            x2={projected.startLine.x2}
            y2={projected.startLine.y2}
            stroke="#0B090A"
            strokeWidth={3.6 * markerScale}
            strokeLinecap="butt"
          />
          <line
            x1={projected.startLine.x1}
            y1={projected.startLine.y1}
            x2={projected.startLine.x2}
            y2={projected.startLine.y2}
            stroke="#FAF7F5"
            strokeWidth={2 * markerScale}
            strokeDasharray={`${2.2 * markerScale} ${1.8 * markerScale}`}
            strokeLinecap="butt"
          />

          {/* Corner Apex Dots & Turn Numbers */}
          {showCorners &&
            projected.cornerMarkers.map((corner) => {
              const isNext = upcomingCorner?.corner.number === corner.number;
              const col = severityColor(corner.severity, isNext);
              return (
                <g key={`corner-${corner.number}`}>
                  <circle
                    cx={corner.cx}
                    cy={corner.cy}
                    r={(isNext ? 3.2 : 2) * markerScale}
                    fill={col}
                    stroke="#0B090A"
                    strokeWidth={0.9 * markerScale}
                  />
                  {/* Counter-rotate labels in radar mode so turn numbers stay upright */}
                  <g
                    transform={
                      isRadar
                        ? `translate(${corner.lx.toFixed(1)}, ${corner.ly.toFixed(1)}) rotate(${(-radarRotationDeg).toFixed(1)}) scale(${markerScale})`
                        : `translate(${corner.lx.toFixed(1)}, ${corner.ly.toFixed(1)})`
                    }
                  >
                    <text
                      x="0"
                      y="0"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={isNext ? '8.5' : '7.5'}
                      fontWeight={isNext ? '800' : '700'}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      fill={isNext ? '#FDE68A' : '#D6D3D1'}
                      stroke="#0B090A"
                      strokeWidth="2.4"
                      paintOrder="stroke"
                    >
                      T{corner.number}
                    </text>
                  </g>
                </g>
              );
            })}

          {/* Live Racers (Directional Arrow for Focused Driver, Color-Coded Markers for Rivals) */}
          {orderedRacers.map((r) => {
            const cx = projected.toX(r.x);
            const cy = projected.toY(r.z);
            const isHighlighted = r.id === focusedRacer?.id;
            // Convert world heading (0 = +Z down, PI/2 = +X right) to SVG degrees where 0deg points UP (-Y)
            const svgAngleDeg = 180 - (r.heading * 180) / Math.PI;

            if (isHighlighted) {
              return (
                <g
                  key={r.id}
                  transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${markerScale})`}
                >
                  <circle
                    cx="0"
                    cy="0"
                    r="8.2"
                    fill="rgba(245, 158, 11, 0.16)"
                    stroke="#F59E0B"
                    strokeWidth="1.5"
                  />
                  <g transform={`rotate(${svgAngleDeg.toFixed(1)})`}>
                    <polygon
                      points="0,-6.2 4.8,4.8 0,2.2 -4.8,4.8"
                      fill="#FBBF24"
                      stroke="#0B090A"
                      strokeWidth="1.3"
                      strokeLinejoin="round"
                    />
                  </g>
                </g>
              );
            }

            return (
              <g
                key={r.id}
                transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) scale(${markerScale})`}
              >
                <g transform={`rotate(${svgAngleDeg.toFixed(1)})`}>
                  <circle
                    cx="0"
                    cy="0"
                    r="3.8"
                    fill={r.loadout.primaryColor}
                    stroke="#0B090A"
                    strokeWidth="1.3"
                  />
                  <polygon
                    points="0,-5.3 2.1,-2.6 -2.1,-2.6"
                    fill={r.loadout.primaryColor}
                  />
                </g>
                {showPositionTags && (
                  <g transform={isRadar ? `rotate(${(-radarRotationDeg).toFixed(1)})` : undefined}>
                    <text
                      x="5.5"
                      y="-4.5"
                      fontSize="7"
                      fontWeight="700"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      fill="#F5F5F4"
                      stroke="#0B090A"
                      strokeWidth="2.2"
                      paintOrder="stroke"
                    >
                      P{r.position}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </g>
    </svg>
  );
}
