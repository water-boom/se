export interface CoverPlateOption {
  id: string;
  name: string;
  kind: 'plate' | 'gradient';
  value: string;
  previewBg: string;
}

export const COVER_PLATE_OPTIONS: CoverPlateOption[] = [
  {
    id: 'topo',
    name: '等高线地形',
    kind: 'plate',
    value: 'plate:topo',
    previewBg: 'linear-gradient(135deg, #F3F1EC 0%, #EAE6DC 100%)',
  },
  {
    id: 'bauhaus',
    name: '包豪斯几何',
    kind: 'plate',
    value: 'plate:bauhaus',
    previewBg: 'linear-gradient(135deg, #F6F3ED 0%, #EDE7DD 100%)',
  },
  {
    id: 'washi',
    name: '宣纸水墨',
    kind: 'plate',
    value: 'plate:washi',
    previewBg: 'linear-gradient(135deg, #F5EFE7 0%, #EFE4DC 100%)',
  },
  {
    id: 'terracotta',
    name: '朱砂窑变',
    kind: 'gradient',
    value: 'linear-gradient(120deg, #EFE5DC 0%, #E7D2C6 52%, #DFC2B4 100%)',
    previewBg: 'linear-gradient(120deg, #EFE5DC 0%, #DFC2B4 100%)',
  },
];

export function CoverPlateArt({
  coverValue,
  isDark = false,
}: {
  coverValue: string | null;
  isDark?: boolean;
}) {
  if (!coverValue) return null;

  if (!coverValue.startsWith('plate:')) {
    return (
      <>
        <div
          className="absolute inset-0 nt-cover-banner"
          style={{ background: coverValue }}
        />
        <div className="cover-paper-grain" />
      </>
    );
  }

  const plate = coverValue.slice('plate:'.length);
  const stroke = isDark ? 'rgba(242,240,235,0.12)' : 'rgba(25,25,24,0.095)';
  const strokeSoft = isDark ? 'rgba(242,240,235,0.055)' : 'rgba(25,25,24,0.05)';
  const accent = isDark ? 'rgba(222,107,79,0.32)' : 'rgba(184,66,44,0.24)';
  const wash = isDark ? 'rgba(242,240,235,0.035)' : 'rgba(25,25,24,0.032)';

  return (
    <>
      {plate === 'bauhaus' ? (
        <svg
          viewBox="0 0 1200 200"
          preserveAspectRatio="xMidYMid slice"
          className="cover-art-svg"
          aria-hidden="true"
        >
          <g fill="none" stroke={stroke} strokeWidth="1">
            <line x1="0" y1="100" x2="1200" y2="100" stroke={strokeSoft} />
            <line x1="300" y1="0" x2="300" y2="200" stroke={strokeSoft} />
            <line x1="600" y1="0" x2="600" y2="200" stroke={strokeSoft} />
            <line x1="900" y1="0" x2="900" y2="200" stroke={strokeSoft} />
            <circle cx="840" cy="100" r="118" fill={wash} />
            <circle cx="840" cy="100" r="68" />
            <rect x="210" y="34" width="132" height="132" fill={wash} />
            <line x1="210" y1="166" x2="342" y2="34" />
            <circle cx="960" cy="64" r="18" fill={accent} stroke="none" />
            <line x1="510" y1="200" x2="710" y2="0" stroke={accent} strokeWidth="1.2" />
          </g>
        </svg>
      ) : plate === 'washi' ? (
        <svg
          viewBox="0 0 1200 200"
          preserveAspectRatio="xMidYMid slice"
          className="cover-art-svg"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="nt-washi-a" cx="26%" cy="55%" r="42%">
              <stop offset="0%" stopColor={isDark ? '#2A2825' : '#E7E3DA'} stopOpacity="0.95" />
              <stop offset="100%" stopColor={isDark ? '#171715' : '#F3F1EC'} stopOpacity="0" />
            </radialGradient>
            <radialGradient id="nt-washi-b" cx="78%" cy="30%" r="36%">
              <stop
                offset="0%"
                stopColor={isDark ? '#DE6B4F' : '#B8422C'}
                stopOpacity={isDark ? '0.14' : '0.09'}
              />
              <stop offset="100%" stopColor={isDark ? '#171715' : '#F3F1EC'} stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="1200" height="200" fill="url(#nt-washi-a)" />
          <rect width="1200" height="200" fill="url(#nt-washi-b)" />
          <path
            d="M-40 155 C 240 120, 460 175, 760 118 C 960 80, 1080 112, 1240 96"
            fill="none"
            stroke={stroke}
            strokeWidth="1"
          />
          <path
            d="M-40 168 C 280 135, 510 185, 800 134 C 980 102, 1090 128, 1240 114"
            fill="none"
            stroke={strokeSoft}
            strokeWidth="1"
          />
        </svg>
      ) : (
        <svg
          viewBox="0 0 1200 200"
          preserveAspectRatio="xMidYMid slice"
          className="cover-art-svg"
          aria-hidden="true"
        >
          <g fill="none" strokeWidth="1">
            <path d="M-60 170 Q 180 65, 420 125 T 900 72 T 1260 135" stroke={stroke} />
            <path d="M-60 142 Q 195 40, 440 102 T 920 50 T 1260 110" stroke={strokeSoft} />
            <path d="M-60 114 Q 210 18, 465 82 T 940 30 T 1260 88" stroke={stroke} />
            <path d="M-60 198 Q 165 92, 395 148 T 880 96 T 1260 162" stroke={strokeSoft} />
            <path
              d="M120 220 C 260 140, 440 158, 620 96 C 780 42, 960 66, 1140 -20"
              stroke={accent}
              strokeDasharray="3 5"
            />
            <circle cx="888" cy="70" r="3" fill={accent} />
            <circle cx="422" cy="124" r="2.5" fill={stroke} />
          </g>
        </svg>
      )}
      <div className="cover-paper-grain" />
    </>
  );
}
