import { Camera, Film, Flag, Play, RotateCcw } from './Icons';
import { CHASSIS_SPECS, TIRE_SPECS } from '../game/loadouts';
import { formatGap, formatLapTime } from '../game/physics';
import { BROADCAST_CAMERA_PRESETS } from '../game/replay';
import type {
  BroadcastCameraMode,
  QualifyingSummary,
  RaceFinishSummary,
  RaceReplayData,
} from '../game/types';

interface PauseModalProps {
  trackName: string;
  isQualifying?: boolean;
  onResume: () => void;
  onRestart: () => void;
  onLockGridEarly?: () => void;
  onOpenGarage: () => void;
  onExitToTitle: () => void;
}

export function PauseModal({
  trackName,
  isQualifying = false,
  onResume,
  onRestart,
  onLockGridEarly,
  onOpenGarage,
  onExitToTitle,
}: PauseModalProps) {
  return (
    <div
      className="fixed inset-0 z-40 bg-[#070506]/82 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isQualifying ? 'Qualifying Paused' : 'Race Paused'}
    >
      <div className="w-full max-w-sm bg-[#110D0E] border border-orange-100/15 rounded-md p-6">
        <h2 className="font-display font-extrabold text-2xl text-white">
          {isQualifying ? 'Qualifying Paused' : 'Race Paused'}
        </h2>
        <p className="text-xs text-stone-400 mt-1">{trackName}</p>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-2.5 rounded bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] text-white font-display font-bold text-sm cursor-pointer"
          >
            {isQualifying ? 'Resume Qualifying' : 'Resume Race'}
          </button>
          {isQualifying && onLockGridEarly && (
            <button
              type="button"
              onClick={onLockGridEarly}
              className="w-full py-2.5 rounded bg-amber-500 hover:bg-amber-400 text-stone-950 font-display font-bold text-sm cursor-pointer"
            >
              Lock Grid &amp; View Lineup
            </button>
          )}
          <button
            type="button"
            onClick={onRestart}
            className="w-full py-2.5 rounded bg-[#1E1718] hover:bg-[#2B2022] border border-orange-100/12 text-stone-100 text-sm font-medium cursor-pointer"
          >
            {isQualifying ? 'Restart Qualifying' : 'Restart Grid'}
          </button>
          <button
            type="button"
            onClick={onOpenGarage}
            className="w-full py-2.5 rounded bg-[#1E1718] hover:bg-[#2B2022] border border-orange-100/12 text-stone-100 text-sm font-medium cursor-pointer"
          >
            Garage &amp; 10 Circuits
          </button>
          <button
            type="button"
            onClick={onExitToTitle}
            className="w-full py-2.5 rounded bg-transparent hover:bg-white/5 text-stone-400 hover:text-stone-200 text-sm cursor-pointer"
          >
            Return to Title
          </button>
        </div>
      </div>
    </div>
  );
}

interface QualifyingResultsModalProps {
  summary: QualifyingSummary;
  onStartRaceFromGrid: () => void;
  onReQualify: () => void;
  onOpenGarage: () => void;
  onReturnTitle: () => void;
}

export function QualifyingResultsModal({
  summary,
  onStartRaceFromGrid,
  onReQualify,
  onOpenGarage,
  onReturnTitle,
}: QualifyingResultsModalProps) {
  const headline =
    summary.playerGridPosition === 1
      ? 'Pole Position — P1'
      : summary.playerGridPosition === 2
        ? 'Front Row Start — P2'
        : `Qualified P${summary.playerGridPosition}`;

  return (
    <div
      className="fixed inset-0 z-40 bg-[#070506]/86 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Qualifying Classification and Starting Grid"
      data-testid="qualifying-results-modal"
    >
      <div className="w-full max-w-2xl bg-[#110D0E] border border-orange-100/15 rounded-md p-6 my-auto">
        <div className="flex items-baseline justify-between gap-4 border-b border-orange-100/10 pb-4">
          <div>
            <h2 className="font-display font-extrabold text-2xl text-white">{headline}</h2>
            <p className="text-xs text-stone-400 mt-1">
              {summary.trackName} · Official Starting Grid Classification
            </p>
          </div>
          {summary.poleTimeMs !== null && (
            <div className="text-right">
              <div className="text-[11px] text-amber-400 font-medium">Pole Benchmark</div>
              <div className="font-telemetry text-sm font-bold text-white">
                {formatLapTime(summary.poleTimeMs)}
              </div>
            </div>
          )}
        </div>

        {/* 3 Quantitative Qualifying Summary Tiles */}
        <div className="grid grid-cols-3 gap-3 my-4">
          <div className="p-3 rounded bg-[#1A1415] border border-orange-100/10">
            <div className="text-[11px] text-stone-400">Starting Grid</div>
            <div className="font-display font-extrabold text-2xl text-amber-400 font-telemetry">
              P{summary.playerGridPosition}
              <span className="text-xs text-stone-400">/{summary.totalRacers}</span>
            </div>
          </div>
          <div className="p-3 rounded bg-[#1A1415] border border-orange-100/10">
            <div className="text-[11px] text-stone-400">Fastest Lap</div>
            <div className="font-telemetry font-bold text-lg text-emerald-300 mt-0.5">
              {summary.playerBestLapMs ? formatLapTime(summary.playerBestLapMs) : 'No Time'}
            </div>
          </div>
          <div className="p-3 rounded bg-[#1A1415] border border-orange-100/10">
            <div className="text-[11px] text-stone-400">Gap to Pole</div>
            <div className="font-telemetry font-bold text-lg text-stone-100 mt-0.5">
              {summary.playerGridPosition === 1 && summary.playerBestLapMs
                ? 'POLE'
                : summary.gapToPoleMs !== null
                  ? formatGap(summary.gapToPoleMs)
                  : 'BACK ROW'}
            </div>
          </div>
        </div>

        {/* Official Starting Grid Lineup Table */}
        <div className="border border-orange-100/10 rounded overflow-hidden mb-5">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#181213] text-stone-400 border-b border-orange-100/10">
                <th className="py-2 px-3">Grid</th>
                <th className="py-2 px-3">Driver</th>
                <th className="py-2 px-3">Chassis</th>
                <th className="py-2 px-3 text-right">Best Lap</th>
                <th className="py-2 px-3 text-right">Delta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-orange-100/8">
              {summary.grid.map((row) => {
                const gridRow = Math.floor((row.gridPosition - 1) / 2) + 1;
                return (
                  <tr
                    key={row.id}
                    className={row.isLocal ? 'bg-orange-500/16 text-white' : 'text-stone-300'}
                  >
                    <td className="py-2 px-3 font-telemetry font-bold whitespace-nowrap">
                      <span className={row.gridPosition === 1 ? 'text-amber-400' : ''}>
                        P{row.gridPosition}
                      </span>
                      <span className="ml-2 text-[10px] font-normal text-stone-500">
                        Row {gridRow}
                      </span>
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-1.5 h-3.5 rounded-xs shrink-0"
                          style={{ backgroundColor: row.primaryColor }}
                        />
                        <span className="font-medium">{row.name}</span>
                      </div>
                    </td>
                    <td className="py-2 px-3 text-stone-400">{CHASSIS_SPECS[row.chassis].name}</td>
                    <td className="py-2 px-3 text-right font-telemetry">
                      {row.bestLapMs ? formatLapTime(row.bestLapMs) : 'NO TIME'}
                    </td>
                    <td className="py-2 px-3 text-right font-telemetry text-stone-400">
                      {row.gridPosition === 1 && row.bestLapMs
                        ? 'POLE'
                        : row.gapToPoleMs !== null
                          ? formatGap(row.gapToPoleMs)
                          : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-start="true"
              onClick={onStartRaceFromGrid}
              className="px-5 py-2.5 rounded bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] text-white font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Flag className="w-3.5 h-3.5" />
              <span>Start Race from P{summary.playerGridPosition}</span>
            </button>
            <button
              type="button"
              onClick={onReQualify}
              className="px-4 py-2.5 rounded bg-[#1E1718] hover:bg-[#2B2022] border border-orange-100/12 text-stone-100 font-medium text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Re-Run Qualifying</span>
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenGarage}
              className="px-3.5 py-2.5 rounded bg-[#1E1718] hover:bg-[#2B2022] border border-orange-100/12 text-stone-200 text-xs cursor-pointer"
            >
              Garage
            </button>
            <button
              type="button"
              onClick={onReturnTitle}
              className="px-3.5 py-2.5 rounded text-stone-400 hover:text-stone-200 text-xs cursor-pointer"
            >
              Title
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface ResultsModalProps {
  summary: RaceFinishSummary;
  replayData: RaceReplayData | null;
  onWatchReplay: (initialCamera?: BroadcastCameraMode, focusDriverId?: string) => void;
  onRaceAgain: () => void;
  onNextTrack: () => void;
  onOpenLeaderboard: () => void;
  onReturnTitle: () => void;
}

export function ResultsModal({
  summary,
  replayData,
  onWatchReplay,
  onRaceAgain,
  onNextTrack,
  onOpenLeaderboard,
  onReturnTitle,
}: ResultsModalProps) {
  const isPodium = summary.position <= 3;
  const gridDelta =
    summary.qualifiedGridPosition != null
      ? summary.qualifiedGridPosition - summary.position
      : null;

  return (
    <div
      className="fixed inset-0 z-40 bg-[#070506]/84 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Checkered Flag Results"
    >
      <div className="w-full max-w-2xl bg-[#110D0E] border border-orange-100/15 rounded-md p-6 my-auto">
        <div className="flex items-baseline justify-between gap-4 border-b border-orange-100/10 pb-4">
          <div>
            <h2 className="font-display font-extrabold text-2xl text-white">
              {summary.position === 1
                ? 'Grand Prix Victory'
                : isPodium
                  ? `Podium Finish — P${summary.position}`
                  : `Checkered Flag — P${summary.position}`}
            </h2>
            <p className="text-xs text-stone-400 mt-1">
              {summary.trackName}
              {summary.qualifiedGridPosition != null && (
                <>
                  {' '}· Started P{summary.qualifiedGridPosition}
                  {gridDelta !== null && gridDelta !== 0
                    ? ` (${gridDelta > 0 ? `+${gridDelta}` : gridDelta} places)`
                    : ' (Held position)'}
                </>
              )}
              {typeof summary.pitStops === 'number' && (
                <>
                  {' '}·{' '}
                  {summary.pitStops > 0
                    ? `${summary.pitStops} Pit Stop${summary.pitStops > 1 ? 's' : ''} (${((summary.totalPitTimeMs ?? 0) / 1000).toFixed(1)}s)`
                    : 'No-Stop Strategy'}
                  {summary.finishTire ? ` · ${TIRE_SPECS[summary.finishTire].name}` : ''}
                </>
              )}
            </p>
          </div>
          {summary.leaderboardSubmitted && summary.leaderboardRank !== null && (
            <div className="text-right">
              <div className="text-[11px] text-emerald-400 font-medium">Global Record Posted</div>
              <div className="font-telemetry text-sm font-bold text-white">
                Circuit Rank #{summary.leaderboardRank}
              </div>
            </div>
          )}
        </div>

        {/* 3 Mastery Stat Tiles */}
        <div className="grid grid-cols-3 gap-3 my-4">
          <div className="p-3 rounded bg-[#1A1415] border border-orange-100/10">
            <div className="text-[11px] text-stone-400">Position</div>
            <div className="font-display font-extrabold text-2xl text-amber-400 font-telemetry">
              P{summary.position}
              <span className="text-xs text-stone-400">/{summary.totalRacers}</span>
            </div>
          </div>
          <div className="p-3 rounded bg-[#1A1415] border border-orange-100/10">
            <div className="text-[11px] text-stone-400">Best Lap</div>
            <div className="font-telemetry font-bold text-lg text-emerald-300 mt-0.5">
              {formatLapTime(summary.bestLapMs)}
            </div>
          </div>
          <div className="p-3 rounded bg-[#1A1415] border border-orange-100/10">
            <div className="text-[11px] text-stone-400">Total Time</div>
            <div className="font-telemetry font-bold text-lg text-stone-100 mt-0.5">
              {formatLapTime(summary.totalTimeMs)}
            </div>
          </div>
        </div>

        {/* Standings Table */}
        <div className="border border-orange-100/10 rounded overflow-hidden mb-4">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#181213] text-stone-400 border-b border-orange-100/10">
                <th className="py-2 px-3">Pos</th>
                <th className="py-2 px-3">Driver</th>
                <th className="py-2 px-3 text-right">Best Lap</th>
                <th className="py-2 px-3 text-right">Gap</th>
                {replayData && <th className="py-2 px-3 text-right">Cam</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-orange-100/8">
              {summary.standings.map((row) => (
                <tr key={row.id} className={row.isLocal ? 'bg-orange-500/16 text-white' : 'text-stone-300'}>
                  <td className="py-2 px-3 font-telemetry font-bold">P{row.position}</td>
                  <td className="py-2 px-3 flex items-center gap-2">
                    <span
                      className="w-1.5 h-3.5 rounded-xs shrink-0"
                      style={{ backgroundColor: row.primaryColor }}
                    />
                    <span className="font-medium">{row.name}</span>
                  </td>
                  <td className="py-2 px-3 text-right font-telemetry">
                    {formatLapTime(row.bestLapMs)}
                  </td>
                  <td className="py-2 px-3 text-right font-telemetry text-stone-400">
                    {row.position === 1 ? 'WINNER' : formatGap(row.gapToLeaderMs)}
                  </td>
                  {replayData && (
                    <td className="py-1.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => onWatchReplay('onboard', row.id)}
                        title={`Watch ${row.name} onboard replay`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#21181A] hover:bg-orange-500/25 border border-orange-100/12 text-[11px] text-amber-300 cursor-pointer"
                      >
                        <Camera className="w-3 h-3" />
                        <span>View</span>
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Race Replay Broadcast Panel */}
        {replayData && (
          <div className="mb-5 p-3.5 rounded bg-[#181213] border border-orange-500/30">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded bg-gradient-to-br from-[#C81E1E] to-[#EA580C] text-white flex items-center justify-center shrink-0">
                  <Film className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-display font-bold text-sm text-white">
                    Race Replay Ready
                  </div>
                  <div className="text-[11px] font-telemetry text-stone-400">
                    {formatLapTime(replayData.durationMs)} captured · {replayData.frames.length} telemetry frames · {replayData.drivers.length} cars
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onWatchReplay('tv_crane', replayData.localDriverId)}
                className="px-4 py-2 rounded bg-amber-500 hover:bg-amber-400 text-stone-950 font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Watch Full Replay</span>
              </button>
            </div>

            <div className="mt-3 pt-2.5 border-t border-orange-100/10 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-stone-400 mr-1 flex items-center gap-1">
                <Camera className="w-3 h-3 text-orange-400" />
                <span>Launch Angle:</span>
              </span>
              {BROADCAST_CAMERA_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onWatchReplay(preset.id, replayData.localDriverId)}
                  className="px-2.5 py-1 rounded bg-[#23191B] hover:bg-orange-500/25 border border-orange-100/12 hover:border-orange-400/40 text-[11px] font-medium text-stone-200 hover:text-amber-300 transition-colors cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-start="true"
              onClick={onRaceAgain}
              className="px-5 py-2.5 rounded bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] text-white font-display font-bold text-xs cursor-pointer"
            >
              Race Again
            </button>
            <button
              type="button"
              onClick={onNextTrack}
              className="px-4 py-2.5 rounded bg-[#1E1718] hover:bg-[#2B2022] border border-orange-100/12 text-stone-100 font-medium text-xs cursor-pointer"
            >
              Next Circuit
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="px-3.5 py-2.5 rounded bg-[#1E1718] hover:bg-[#2B2022] border border-orange-100/12 text-stone-200 text-xs cursor-pointer"
            >
              Leaderboard
            </button>
            <button
              type="button"
              onClick={onReturnTitle}
              className="px-3.5 py-2.5 rounded text-stone-400 hover:text-stone-200 text-xs cursor-pointer"
            >
              Title
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
