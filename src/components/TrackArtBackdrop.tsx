import { useEffect, useState } from 'react';
import { getTrackLoadingArt, type TrackArtVariant } from '../game/trackLoadingArt';
import { getTrackDefinition } from '../game/tracks';

interface TrackArtBackdropProps {
  trackId: string;
  className?: string;
  animate?: boolean;
}

function ScenicBiomeSvg({ variant }: { variant: Exclude<TrackArtVariant, 'photo'> }) {
  if (variant === 'sahara') {
    return (
      <svg
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full block"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="sahara-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#160809" />
            <stop offset="38%" stopColor="#7C1D13" />
            <stop offset="70%" stopColor="#EA580C" />
            <stop offset="100%" stopColor="#FBBF24" />
          </linearGradient>
          <radialGradient id="sahara-sun" cx="68%" cy="46%" r="36%">
            <stop offset="0%" stopColor="#FEF3C7" stopOpacity="0.95" />
            <stop offset="35%" stopColor="#F59E0B" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#DC2626" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="sahara-road" x1="0.4" y1="0" x2="0.6" y2="1">
            <stop offset="0%" stopColor="#261714" />
            <stop offset="100%" stopColor="#120B0A" />
          </linearGradient>
        </defs>
        <rect width="1600" height="900" fill="url(#sahara-sky)" />
        <rect width="1600" height="900" fill="url(#sahara-sun)" />
        {/* Fiery setting sun */}
        <circle cx="1090" cy="405" r="92" fill="#FEF08A" opacity="0.92" />
        {/* Distant desert ridges */}
        <path d="M0 520 Q280 430 560 495 T1180 465 T1600 505 L1600 900 L0 900 Z" fill="#4C1D11" />
        <path d="M0 585 Q340 490 720 555 T1360 510 L1600 550 L1600 900 L0 900 Z" fill="#2F130D" />
        {/* Sweeping desert circuit tarmac */}
        <path
          d="M 1020 535 C 880 570, 1280 650, 980 740 C 700 820, 420 790, 210 900 L 790 900 C 990 790, 1390 740, 1110 535 Z"
          fill="url(#sahara-road)"
        />
        {/* Glowing ember curbs & racing light trails */}
        <path
          d="M 1035 538 C 905 574, 1260 650, 965 738 C 690 820, 460 798, 280 900"
          fill="none"
          stroke="#F97316"
          strokeWidth="6"
          strokeDasharray="24 18"
          opacity="0.9"
        />
        <path
          d="M 1070 540 C 1010 588, 1295 660, 1025 760 C 815 835, 620 845, 515 900"
          fill="none"
          stroke="#FBBF24"
          strokeWidth="4"
          opacity="0.85"
        />
        <path
          d="M 1062 542 C 990 588, 1265 658, 998 754 C 770 830, 560 838, 430 900"
          fill="none"
          stroke="#EF4444"
          strokeWidth="5"
          opacity="0.8"
        />
        {/* Foreground dark dune silhouette */}
        <path d="M0 720 Q230 660 440 740 L0 900 Z" fill="#140A09" />
      </svg>
    );
  }

  if (variant === 'alpine') {
    return (
      <svg
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full block"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="alpine-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#12080B" />
            <stop offset="42%" stopColor="#7F1D1D" />
            <stop offset="72%" stopColor="#EA580C" />
            <stop offset="100%" stopColor="#FDE68A" />
          </linearGradient>
          <linearGradient id="alpine-peak" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3B1A1A" />
            <stop offset="100%" stopColor="#140B0C" />
          </linearGradient>
        </defs>
        <rect width="1600" height="900" fill="url(#alpine-sky)" />
        {/* Sunburst behind peaks */}
        <circle cx="820" cy="430" r="145" fill="#FBBF24" opacity="0.32" />
        {/* Jagged Alpine mountain range */}
        <polygon
          points="0,560 190,290 360,460 560,210 770,440 990,185 1210,415 1420,255 1600,450 1600,900 0,900"
          fill="#2A1113"
        />
        {/* Ember alpenglow mountain highlights */}
        <polygon points="560,210 620,315 520,340" fill="#F97316" opacity="0.45" />
        <polygon points="990,185 1060,305 945,320" fill="#FBBF24" opacity="0.42" />
        <polygon points="1420,255 1480,350 1370,365" fill="#EF4444" opacity="0.38" />
        {/* Midground pine ridges */}
        <path
          d="M0 610 L180 540 L420 595 L720 510 L1080 570 L1380 515 L1600 565 L1600 900 L0 900 Z"
          fill="url(#alpine-peak)"
        />
        {/* Elevated mountain GP rollercoaster tarmac */}
        <path
          d="M 520 565 C 760 580, 380 665, 760 720 C 1090 765, 1180 825, 1340 900 L 790 900 C 590 805, 190 735, 455 565 Z"
          fill="#1B1516"
        />
        {/* Fiery speed streaks & curbs */}
        <path
          d="M 485 568 C 310 665, 650 755, 910 900"
          fill="none"
          stroke="#DC2626"
          strokeWidth="6"
          strokeDasharray="22 16"
        />
        <path
          d="M 505 568 C 480 658, 860 740, 1140 900"
          fill="none"
          stroke="#F59E0B"
          strokeWidth="4.5"
          opacity="0.9"
        />
        <path
          d="M 520 568 C 560 648, 955 735, 1230 900"
          fill="none"
          stroke="#FEF08A"
          strokeWidth="2.5"
          opacity="0.7"
        />
      </svg>
    );
  }

  if (variant === 'rainforest') {
    return (
      <svg
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full block"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="rf-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0E0E0B" />
            <stop offset="45%" stopColor="#5C1D11" />
            <stop offset="78%" stopColor="#D97706" />
            <stop offset="100%" stopColor="#1B140E" />
          </linearGradient>
          <radialGradient id="rf-mist" cx="52%" cy="54%" r="48%">
            <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.52" />
            <stop offset="60%" stopColor="#DC2626" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#0B090A" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="1600" height="900" fill="url(#rf-sky)" />
        <rect width="1600" height="900" fill="url(#rf-mist)" />
        {/* Misty volcanic hills */}
        <path d="M0 500 Q360 350 760 470 T1600 410 L1600 900 L0 900 Z" fill="#1D1712" />
        {/* Rainforest canopy silhouettes flanking circuit */}
        <path
          d="M0 240 Q140 270 250 380 Q340 430 410 530 L0 580 Z"
          fill="#10130E"
        />
        <path
          d="M1600 200 Q1420 260 1310 385 Q1210 440 1140 535 L1600 580 Z"
          fill="#10130E"
        />
        {/* Wet reflective double-apex asphalt */}
        <path
          d="M 760 510 C 900 570, 1210 620, 1020 740 C 850 845, 580 825, 390 900 L 1060 900 C 1320 770, 1280 610, 815 510 Z"
          fill="#171313"
        />
        {/* Golden & crimson wet-tarmac reflections */}
        <path
          d="M 780 515 C 970 590, 1230 645, 980 765 C 820 840, 665 855, 575 900"
          fill="none"
          stroke="#F97316"
          strokeWidth="6"
          opacity="0.88"
        />
        <path
          d="M 795 515 C 1025 595, 1255 655, 1030 780 C 895 855, 780 865, 710 900"
          fill="none"
          stroke="#FBBF24"
          strokeWidth="3.5"
          opacity="0.82"
        />
        <path
          d="M 768 514 C 910 575, 1170 630, 945 748 C 780 830, 560 835, 440 900"
          fill="none"
          stroke="#DC2626"
          strokeWidth="5"
          strokeDasharray="20 16"
        />
      </svg>
    );
  }

  // Harbor Foundry (industrial night forge cranes & molten glow)
  return (
    <svg
      viewBox="0 0 1600 900"
      preserveAspectRatio="xMidYMid slice"
      className="w-full h-full block"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="hf-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#090708" />
          <stop offset="52%" stopColor="#2B0E0E" />
          <stop offset="82%" stopColor="#9A3412" />
          <stop offset="100%" stopColor="#140C0C" />
        </linearGradient>
        <radialGradient id="hf-flood" cx="30%" cy="35%" r="38%">
          <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.45" />
          <stop offset="55%" stopColor="#EA580C" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#090708" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1600" height="900" fill="url(#hf-sky)" />
      <rect width="1600" height="900" fill="url(#hf-flood)" />
      {/* Industrial harbor skyline & gantry cranes */}
      <g fill="#160E0F">
        <rect x="70" y="340" width="24" height="240" />
        <rect x="40" y="330" width="290" height="18" />
        <polygon points="94,348 290,348 240,420 94,365" />
        <rect x="1220" y="290" width="28" height="290" />
        <rect x="1040" y="280" width="360" height="20" />
        <rect x="1390" y="370" width="170" height="200" />
        <rect x="380" y="420" width="160" height="160" />
        <rect x="570" y="455" width="190" height="125" />
        <rect x="860" y="440" width="210" height="140" />
      </g>
      {/* Floodlight beams */}
      <polygon points="300,348 160,760 520,760" fill="#F59E0B" opacity="0.09" />
      <polygon points="1080,300 900,760 1280,760" fill="#F97316" opacity="0.1" />
      {/* Dockyard hairpin asphalt */}
      <path
        d="M 190 570 L 1460 570 L 1600 900 L 0 900 Z"
        fill="#130E0F"
      />
      <path
        d="M 620 570 C 440 650, 290 735, 220 900 L 1180 900 C 1070 740, 960 655, 860 570 Z"
        fill="#1E1718"
      />
      {/* Glowing brake trails & floodlit lane edges */}
      <path d="M 655 572 C 510 660, 410 745, 355 900" fill="none" stroke="#EF4444" strokeWidth="6" />
      <path d="M 825 572 C 920 660, 1005 745, 1065 900" fill="none" stroke="#F97316" strokeWidth="6" />
      <path
        d="M 740 572 C 725 675, 710 780, 705 900"
        fill="none"
        stroke="#FBBF24"
        strokeWidth="4"
        strokeDasharray="28 24"
        opacity="0.8"
      />
    </svg>
  );
}

export default function TrackArtBackdrop({
  trackId,
  className = '',
  animate = false,
}: TrackArtBackdropProps) {
  const art = getTrackLoadingArt(trackId);
  const track = getTrackDefinition(trackId);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [trackId]);

  const showPhoto = art.variant === 'photo' && Boolean(art.imageUrl) && !imgFailed;

  return (
    <div
      className={`relative overflow-hidden ${className}`}
      style={{ background: art.fallbackGradient }}
    >
      {showPhoto ? (
        <img
          key={art.imageUrl}
          src={art.imageUrl}
          alt={`${track.name} — ${track.country} racing circuit`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`w-full h-full object-cover object-center transition-transform duration-[2200ms] ease-out ${
            animate ? 'scale-105' : 'scale-100'
          }`}
        />
      ) : (
        <ScenicBiomeSvg
          variant={art.variant === 'photo' ? 'harbor' : art.variant}
        />
      )}
    </div>
  );
}
