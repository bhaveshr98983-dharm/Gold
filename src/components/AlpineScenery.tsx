import React from 'react';

export const AlpineTopBackdrop: React.FC = () => (
  <div
    className="pointer-events-none absolute inset-x-0 top-0 h-[340px] overflow-hidden select-none"
    aria-hidden="true"
  >
    {/* Warm sunrise sky gradient */}
    <div
      className="absolute inset-0"
      style={{
        background:
          'linear-gradient(180deg, #F5E6D3 0%, #F7EBDD 42%, #EFE8DD 75%, rgba(244, 238, 226, 0) 100%)',
      }}
    />

    <svg
      viewBox="0 0 1440 340"
      preserveAspectRatio="xMidYMin slice"
      className="relative h-full w-full"
    >
      <defs>
        <radialGradient id="alpineSunGlow" cx="50%" cy="32%" r="42%">
          <stop offset="0%" stopColor="#FFF5D6" stopOpacity="0.98" />
          <stop offset="55%" stopColor="#FADDA8" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#FADDA8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="skyWash" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F5E1CE" />
          <stop offset="100%" stopColor="#F4EEE2" stopOpacity="0" />
        </linearGradient>
      </defs>

      <rect width="1440" height="340" fill="url(#skyWash)" />

      {/* Warm Sun Disc & Glow */}
      <circle cx="715" cy="96" r="145" fill="url(#alpineSunGlow)" />
      <circle cx="715" cy="94" r="78" fill="#FCE8B8" opacity="0.88" />

      {/* Soft Cream Clouds */}
      <g fill="#FFFDF9" opacity="0.82">
        <path d="M120 72c18-16 46-18 68-4 14-10 38-6 46 8 18 2 30 16 26 28H96c-8-14 6-26 24-24z" />
        <path d="M1040 58c24-22 64-24 92-4 18-14 52-8 64 12 24 4 36 22 30 34H996c-12-16 8-34 44-42z" />
        <path d="M415 52c14-11 36-11 50-1 10-7 28-4 34 7H396c-5-8 5-14 19-6z" opacity="0.7" />
      </g>

      {/* Distant Lavender-Slate Mountains (Left & Center) */}
      <path
        d="M-20 230 L110 120 L215 162 L350 92 L490 165 L615 112 L755 182 L885 118 L1040 175 L1190 98 L1340 156 L1460 112 L1460 280 L-20 280 Z"
        fill="#B6AFC6"
        opacity="0.72"
      />
      {/* Highlight facets on lavender peaks */}
      <path
        d="M350 92 L412 162 L322 184 L215 162 Z"
        fill="#D1CADD"
        opacity="0.65"
      />
      <path
        d="M615 112 L690 178 L585 190 L490 165 Z"
        fill="#CEC6DA"
        opacity="0.6"
      />

      {/* Sunlit Peach & Terracotta Mid Peaks (Right & Center-Right) */}
      <path
        d="M520 228 L695 128 L825 178 L975 104 L1120 172 L1270 108 L1460 194 L1460 300 L520 300 Z"
        fill="#E5A287"
        opacity="0.78"
      />
      <path
        d="M975 104 L1055 184 L922 206 L825 178 Z"
        fill="#F4C7AD"
        opacity="0.78"
      />
      <path
        d="M1270 108 L1358 196 L1220 212 L1120 172 Z"
        fill="#F2BEA0"
        opacity="0.75"
      />

      {/* Sage & Mist Foothills */}
      <path
        d="M-20 265 Q 190 198 410 236 T 890 226 T 1460 238 L1460 340 L-20 340 Z"
        fill="#9EB9B2"
        opacity="0.58"
      />
      <path
        d="M-20 295 Q 280 232 560 272 T 1120 258 T 1460 282 L1460 340 L-20 340 Z"
        fill="#F4EEE2"
        opacity="0.92"
      />

      {/* Deep Teal Pine Silhouettes Left & Right Edges */}
      <g fill="#1D515E" opacity="0.88">
        <path d="M18 228 L30 162 L42 228 Z" />
        <path d="M44 236 L58 152 L72 236 Z" />
        <path d="M74 242 L86 184 L98 242 Z" />
        <path d="M1346 232 L1360 156 L1374 232 Z" />
        <path d="M1374 238 L1390 144 L1406 238 Z" />
        <path d="M1406 244 L1420 178 L1434 244 Z" />
      </g>

      {/* Soft fade into main canvas */}
      <rect
        x="0"
        y="250"
        width="1440"
        height="90"
        fill="url(#alpineFadeBottom)"
        opacity="0"
      />
    </svg>
    <div
      className="absolute inset-x-0 bottom-0 h-24"
      style={{
        background: 'linear-gradient(180deg, rgba(244,238,226,0) 0%, #F4EEE2 100%)',
      }}
    />
  </div>
);

export const AlpineBottomBanner: React.FC<{ motto: string }> = ({ motto }) => (
  <div className="relative mt-8 overflow-hidden rounded-[26px] border border-[#E5DAC6] bg-[#EFE8DA]">
    <svg
      viewBox="0 0 1200 180"
      preserveAspectRatio="xMidYMid slice"
      className="h-36 w-full sm:h-40"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="valleySky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F5EFE3" />
          <stop offset="100%" stopColor="#DCE8E4" />
        </linearGradient>
        <linearGradient id="valleyWater" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#A9C7CB" />
          <stop offset="50%" stopColor="#D7E6E4" />
          <stop offset="100%" stopColor="#8DB4BC" />
        </linearGradient>
      </defs>

      <rect width="1200" height="180" fill="url(#valleySky)" />

      {/* Warm Peach & Sage Valley Hills */}
      <path d="M0 95 Q 160 28 360 88 T 780 74 T 1200 58 L1200 180 L0 180 Z" fill="#E8B093" opacity="0.65" />
      <path d="M0 116 Q 240 62 520 108 T 1020 82 L1200 96 L1200 180 L0 180 Z" fill="#7EA6A2" opacity="0.72" />
      <path d="M0 132 Q 300 92 640 124 T 1200 102 L1200 180 L0 180 Z" fill="#2E6471" opacity="0.82" />

      {/* Calm Mirror Lake Strip */}
      <rect x="0" y="138" width="1200" height="42" fill="url(#valleyWater)" opacity="0.88" />
      <line x1="280" y1="154" x2="540" y2="154" stroke="#F9F5EC" strokeWidth="1.5" opacity="0.6" />
      <line x1="650" y1="164" x2="920" y2="164" stroke="#F9F5EC" strokeWidth="1.5" opacity="0.55" />

      {/* Pine Trees Left & Right */}
      <g fill="#194B57">
        <path d="M40 138 L52 86 L64 138 Z" />
        <path d="M68 142 L82 72 L96 142 Z" />
        <path d="M102 140 L114 96 L126 140 Z" />
        <path d="M1068 138 L1082 76 L1096 138 Z" />
        <path d="M1102 142 L1116 88 L1130 142 Z" />
        <path d="M1134 140 L1148 96 L1162 140 Z" />
      </g>

      {/* Autumn Corner Leaves */}
      <g>
        <ellipse cx="24" cy="158" rx="28" ry="18" fill="#E07D5B" opacity="0.92" />
        <ellipse cx="56" cy="172" rx="22" ry="14" fill="#F2AE6C" opacity="0.95" />
        <ellipse cx="1174" cy="156" rx="30" ry="20" fill="#DE7B5A" opacity="0.92" />
        <ellipse cx="1142" cy="172" rx="24" ry="14" fill="#EBB46B" opacity="0.95" />
      </g>
    </svg>

    {/* Centered Cream Pill Banner */}
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4">
      <div className="flex items-center gap-3 rounded-full border border-[#E5DAC6] bg-[#FAF5EB]/95 px-6 py-2.5 shadow-[0_10px_28px_rgba(18,59,72,0.12)]">
        <span className="hidden h-px w-7 bg-[#D6B178] sm:inline-block" />
        <span className="font-serif text-sm font-medium italic tracking-wide text-[#164452] sm:text-base">
          {motto}
        </span>
        <span className="hidden h-px w-7 bg-[#D6B178] sm:inline-block" />
      </div>
    </div>
  </div>
);

export const KpiMountainWave: React.FC<{
  variant: 'lavender' | 'peach' | 'sage' | 'teal';
}> = ({ variant }) => {
  const palettes = {
    lavender: { back: '#C7BCD8', mid: '#A195BA', front: '#8478A3' },
    peach: { back: '#F4C5AC', mid: '#E59A79', front: '#D47B58' },
    sage: { back: '#B7CEBF', mid: '#7FA38D', front: '#557B65' },
    teal: { back: '#9EC2CB', mid: '#568D9C', front: '#2B6777' },
  }[variant];

  return (
    <svg
      viewBox="0 0 240 68"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-14 w-full select-none"
      aria-hidden="true"
    >
      <path
        d="M0 36 Q 38 14 78 30 T 165 24 T 240 32 L240 68 L0 68 Z"
        fill={palettes.back}
        opacity="0.72"
      />
      <path
        d="M0 46 Q 55 24 108 40 T 195 32 L240 42 L240 68 L0 68 Z"
        fill={palettes.mid}
        opacity="0.78"
      />
      <path
        d="M0 54 Q 68 38 132 50 T 240 46 L240 68 L0 68 Z"
        fill={palettes.front}
        opacity="0.86"
      />
    </svg>
  );
};

export const MiniScenicThumb: React.FC<{
  variant: 'lavender' | 'peach' | 'teal';
}> = ({ variant }) => {
  const colors = {
    lavender: { sky: '#F4E8DC', sun: '#F9D89C', m1: '#B5AAC9', m2: '#7F739D' },
    peach: { sky: '#F7E7DA', sun: '#FCE1A6', m1: '#E9AA8B', m2: '#C87857' },
    teal: { sky: '#E8F0EC', sun: '#F8DDA4', m1: '#7CAAB2', m2: '#235A69' },
  }[variant];

  return (
    <svg
      viewBox="0 0 64 44"
      className="h-11 w-16 shrink-0 rounded-xl border border-[#E6DCC8] shadow-xs"
      aria-hidden="true"
    >
      <rect width="64" height="44" fill={colors.sky} rx="8" />
      <circle cx="38" cy="15" r="7" fill={colors.sun} />
      <path d="M0 30 L16 17 L32 27 L48 15 L64 26 L64 44 L0 44 Z" fill={colors.m1} />
      <path d="M0 36 L22 25 L40 34 L56 26 L64 33 L64 44 L0 44 Z" fill={colors.m2} />
    </svg>
  );
};

export const LotusMark: React.FC<{ className?: string }> = ({ className = 'h-6 w-8' }) => (
  <svg viewBox="0 0 48 32" fill="none" className={className} aria-hidden="true">
    <path
      d="M24 4C20.5 11 20.5 19 24 25C27.5 19 27.5 11 24 4Z"
      stroke="#E8C688"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M24 25C18 22 14 16 14 10C18.5 12 21.5 17 24 25Z"
      stroke="#E8C688"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path
      d="M24 25C30 22 34 16 34 10C29.5 12 26.5 17 24 25Z"
      stroke="#E8C688"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path
      d="M24 26C16 26 9 23 6 17C11.5 17.5 16.5 20.5 24 26Z"
      stroke="#E8C688"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
    <path
      d="M24 26C32 26 39 23 42 17C36.5 17.5 31.5 20.5 24 26Z"
      stroke="#E8C688"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
  </svg>
);
