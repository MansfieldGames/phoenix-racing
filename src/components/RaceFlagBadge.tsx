import type { RaceFlagState, RaceFlagType } from '../game/types';

interface RaceFlagBadgeProps {
  flagState: RaceFlagState;
  variant?: 'hud' | 'compact';
}

function FlagSvg({ type, size = 34 }: { type: Exclude<RaceFlagType, 'none'>; size?: number }) {
  const height = Math.round(size * 0.76);
  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 36 28"
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      {/* Flagstaff pole */}
      <rect x="2" y="2" width="2.6" height="24" rx="1" fill="#D6D3D1" />
      <circle cx="3.3" cy="2.2" r="1.8" fill="#FAF7F5" />

      {/* Waving flag cloth */}
      <g className="race-flag-wave">
        {type === 'yellow' && (
          <>
            <path
              d="M 5 3.5 C 12 1.8, 22 5.4, 33 3.2 L 33 20.2 C 22 22.4, 12 18.8, 5 20.5 Z"
              fill="#FACC15"
              stroke="#713F12"
              strokeWidth="0.9"
            />
            <path
              d="M 14 4.1 C 18 5.2, 22 5.2, 26 4.1 L 26 20.4 C 22 21.4, 18 21.4, 14 20.4 Z"
              fill="#EAB308"
              opacity="0.45"
            />
          </>
        )}

        {type === 'blue' && (
          <>
            <clipPath id="blue-flag-cloth-clip">
              <path d="M 5 3.5 C 12 1.8, 22 5.4, 33 3.2 L 33 20.2 C 22 22.4, 12 18.8, 5 20.5 Z" />
            </clipPath>
            <g clipPath="url(#blue-flag-cloth-clip)">
              <rect x="4" y="1" width="30" height="22" fill="#2563EB" />
              {/* Authentic FIA/IMSA diagonal yellow stripe on blue flag */}
              <polygon points="5,20.5 29,2.5 34,2.5 11,21.5" fill="#FACC15" />
            </g>
            <path
              d="M 5 3.5 C 12 1.8, 22 5.4, 33 3.2 L 33 20.2 C 22 22.4, 12 18.8, 5 20.5 Z"
              fill="none"
              stroke="#1E3A8A"
              strokeWidth="0.9"
            />
          </>
        )}

        {type === 'checkered' && (
          <>
            <clipPath id="checkered-flag-cloth-clip">
              <path d="M 5 3.5 C 12 1.8, 22 5.4, 33 3.2 L 33 20.2 C 22 22.4, 12 18.8, 5 20.5 Z" />
            </clipPath>
            <g clipPath="url(#checkered-flag-cloth-clip)">
              <rect x="4" y="1" width="30" height="22" fill="#FAF7F5" />
              {/* 4x3 Motorsport Checkered Grid */}
              {[0, 1, 2].map((row) =>
                [0, 1, 2, 3].map((col) =>
                  (row + col) % 2 === 0 ? (
                    <rect
                      key={`${row}-${col}`}
                      x={5 + col * 7}
                      y={2.5 + row * 6.2}
                      width="7"
                      height="6.2"
                      fill="#0B090A"
                    />
                  ) : null,
                ),
              )}
            </g>
            <path
              d="M 5 3.5 C 12 1.8, 22 5.4, 33 3.2 L 33 20.2 C 22 22.4, 12 18.8, 5 20.5 Z"
              fill="none"
              stroke="#D6D3D1"
              strokeWidth="0.9"
            />
          </>
        )}

        {type === 'green' && (
          <>
            <path
              d="M 5 3.5 C 12 1.8, 22 5.4, 33 3.2 L 33 20.2 C 22 22.4, 12 18.8, 5 20.5 Z"
              fill="#10B981"
              stroke="#065F46"
              strokeWidth="0.9"
            />
            <path
              d="M 14 4.1 C 18 5.2, 22 5.2, 26 4.1 L 26 20.4 C 22 21.4, 18 21.4, 14 20.4 Z"
              fill="#059669"
              opacity="0.45"
            />
          </>
        )}
      </g>
    </svg>
  );
}

const FLAG_STYLES: Record<
  Exclude<RaceFlagType, 'none'>,
  {
    container: string;
    title: string;
    detail: string;
    compactBg: string;
    compactText: string;
  }
> = {
  yellow: {
    container: 'bg-[#FACC15] border-[#FEF08A]/70 text-stone-950',
    title: 'text-stone-950',
    detail: 'text-stone-900',
    compactBg: 'bg-[#FACC15] border-[#FEF08A]/70',
    compactText: 'text-stone-950',
  },
  blue: {
    container: 'bg-[#1D4ED8] border-[#60A5FA]/65 text-white',
    title: 'text-white',
    detail: 'text-blue-100',
    compactBg: 'bg-[#1D4ED8] border-[#60A5FA]/65',
    compactText: 'text-white',
  },
  checkered: {
    container: 'bg-[#110D0E]/96 border-stone-200/55 text-white',
    title: 'text-white',
    detail: 'text-stone-300',
    compactBg: 'bg-[#141011]/95 border-stone-200/55',
    compactText: 'text-white',
  },
  green: {
    container: 'bg-[#059669] border-[#6EE7B7]/60 text-white',
    title: 'text-white',
    detail: 'text-emerald-50',
    compactBg: 'bg-[#059669] border-[#6EE7B7]/60',
    compactText: 'text-white',
  },
};

export default function RaceFlagBadge({ flagState, variant = 'hud' }: RaceFlagBadgeProps) {
  if (flagState.flag === 'none') return null;

  const style = FLAG_STYLES[flagState.flag];

  if (variant === 'compact') {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="hud-race-flag"
        data-flag={flagState.flag}
        className={`px-2.5 py-1.5 rounded border flex items-center gap-2 shrink-0 ${style.compactBg} ${style.compactText}`}
      >
        <FlagSvg type={flagState.flag} size={22} />
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display font-extrabold text-[11px] tracking-wider whitespace-nowrap">
            {flagState.label}
          </span>
          {flagState.sector !== null && (
            <span className="font-telemetry text-[10px] font-bold opacity-85 whitespace-nowrap">
              S{flagState.sector}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="hud-race-flag"
      data-flag={flagState.flag}
      className={`rounded border px-3.5 py-2.5 flex items-center gap-3 ${style.container}`}
    >
      <FlagSvg type={flagState.flag} size={34} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className={`font-display font-extrabold text-xs tracking-wider leading-none ${style.title}`}>
            {flagState.label}
          </span>
          {flagState.sector !== null && (
            <span className={`font-telemetry text-[10px] font-bold leading-none opacity-85 ${style.title}`}>
              SEC {flagState.sector}
            </span>
          )}
        </div>
        {flagState.detail && (
          <div className={`mt-1 text-[11px] font-medium leading-snug truncate ${style.detail}`}>
            {flagState.detail}
          </div>
        )}
      </div>
    </div>
  );
}
