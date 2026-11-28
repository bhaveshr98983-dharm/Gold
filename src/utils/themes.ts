import { FontPresetId, ThemeId } from '../types';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  nameGu: string;
  tag?: string;
  isDark: boolean;
  isGlass?: boolean;
  defaultRadiusPx?: number;
  swatchPrimary: string;
  swatchBg: string;
  swatchSurface: string;
  swatchAccent: string;
}

export const APP_THEMES: ThemeDefinition[] = [
  {
    id: 'alpine-serenity',
    name: 'Alpine Sunrise & Deep Teal',
    nameGu: 'આલ્પાઇન સનરાઇઝ અને ટીલ (ફોટો ડિઝાઇન)',
    tag: 'SCENIC EDITION',
    isDark: false,
    defaultRadiusPx: 22,
    swatchPrimary: '#164452',
    swatchBg: '#f4eee2',
    swatchSurface: '#faf5eb',
    swatchAccent: '#1e6b7b',
  },
  {
    id: 'apple-android-hybrid',
    name: 'Cupertino × Material Hybrid',
    nameGu: 'Apple + Android હાઇબ્રિડ (નવું)',
    tag: 'NEW HYBRID OS',
    isDark: false,
    isGlass: true,
    defaultRadiusPx: 22,
    swatchPrimary: '#0f172a',
    swatchBg: '#eef2ff',
    swatchSurface: '#ffffff',
    swatchAccent: '#2563eb',
  },
  {
    id: 'apple-ios',
    name: 'Apple iOS Liquid',
    nameGu: 'Apple iOS લાઇટ (Cupertino)',
    tag: 'APPLE OS',
    isDark: false,
    isGlass: true,
    defaultRadiusPx: 18,
    swatchPrimary: '#1c1c1e',
    swatchBg: '#f2f2f7',
    swatchSurface: '#ffffff',
    swatchAccent: '#007aff',
  },
  {
    id: 'apple-ios-dark',
    name: 'Apple iOS Pro Dark',
    nameGu: 'Apple iOS ડાર્ક (OLED)',
    tag: 'APPLE DARK',
    isDark: true,
    isGlass: true,
    defaultRadiusPx: 18,
    swatchPrimary: '#f5f5f7',
    swatchBg: '#09090b',
    swatchSurface: '#1c1c1e',
    swatchAccent: '#0a84ff',
  },
  {
    id: 'android-material',
    name: 'Android Material You',
    nameGu: 'નવું Android (Material You)',
    tag: 'ANDROID 16',
    isDark: false,
    defaultRadiusPx: 24,
    swatchPrimary: '#1d1b20',
    swatchBg: '#f3edf7',
    swatchSurface: '#fef7ff',
    swatchAccent: '#6750a4',
  },
  {
    id: 'aurum-light',
    name: 'Aurum Ivory',
    nameGu: 'ઓરમ આઇવરી',
    isDark: false,
    swatchPrimary: '#0f172a',
    swatchBg: '#f8fafc',
    swatchSurface: '#ffffff',
    swatchAccent: '#b45309',
  },
  {
    id: 'obsidian-gold',
    name: 'Obsidian Gold',
    nameGu: 'ઓબ્સિડિયન ગોલ્ડ',
    isDark: true,
    swatchPrimary: '#f8fafc',
    swatchBg: '#0b0f19',
    swatchSurface: '#131a29',
    swatchAccent: '#eab308',
  },
  {
    id: 'emerald-mint',
    name: 'Emerald Institutional',
    nameGu: 'એમેરાલ્ડ મિન્ટ',
    isDark: false,
    swatchPrimary: '#064e3b',
    swatchBg: '#f2fbf7',
    swatchSurface: '#ffffff',
    swatchAccent: '#059669',
  },
  {
    id: 'midnight-cobalt',
    name: 'Midnight Cobalt',
    nameGu: 'મિડનાઇટ કોબાલ્ટ',
    isDark: true,
    swatchPrimary: '#eff6ff',
    swatchBg: '#091124',
    swatchSurface: '#101b36',
    swatchAccent: '#38bdf8',
  },
  {
    id: 'crimson-carbon',
    name: 'Carbon Crimson',
    nameGu: 'કાર્બન ક્રિમસન',
    isDark: true,
    swatchPrimary: '#fafafa',
    swatchBg: '#121215',
    swatchSurface: '#1b1b20',
    swatchAccent: '#f43f5e',
  },
  {
    id: 'nordic-frost',
    name: 'Nordic Frost',
    nameGu: 'નોર્ડિક ફ્રોસ્ટ',
    isDark: false,
    swatchPrimary: '#1e293b',
    swatchBg: '#f1f5f9',
    swatchSurface: '#ffffff',
    swatchAccent: '#0284c7',
  },
  {
    id: 'royal-plum',
    name: 'Royal Plum',
    nameGu: 'રોયલ પ્લમ',
    isDark: false,
    swatchPrimary: '#2e1065',
    swatchBg: '#faf7ff',
    swatchSurface: '#ffffff',
    swatchAccent: '#7c3aed',
  },
  {
    id: 'cyber-emerald',
    name: 'Terminal Matrix',
    nameGu: 'ટર્મિનલ ગ્રીન',
    isDark: true,
    swatchPrimary: '#ecfdf5',
    swatchBg: '#071310',
    swatchSurface: '#0d1f1a',
    swatchAccent: '#10b981',
  },
  {
    id: 'sandstone-bronze',
    name: 'Sandstone Bronze',
    nameGu: 'સેન્ડસ્ટોન બ્રોન્ઝ',
    isDark: false,
    swatchPrimary: '#292524',
    swatchBg: '#faf6f0',
    swatchSurface: '#ffffff',
    swatchAccent: '#c2410c',
  },
  {
    id: 'monochrome-ink',
    name: 'Swiss Ink',
    nameGu: 'સ્વિસ ઇંક',
    isDark: false,
    swatchPrimary: '#09090b',
    swatchBg: '#ffffff',
    swatchSurface: '#fafafa',
    swatchAccent: '#18181b',
  },
  {
    id: 'glass-aurora',
    name: 'Glass Aurora',
    nameGu: 'ગ્લાસ ઓરોરા (Glass)',
    isDark: false,
    isGlass: true,
    swatchPrimary: '#0f172a',
    swatchBg: '#dbeafe',
    swatchSurface: '#ffffff',
    swatchAccent: '#0284c7',
  },
];

export function getThemeDefinition(themeId?: string): ThemeDefinition {
  return APP_THEMES.find((t) => t.id === themeId) || APP_THEMES[0];
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#ffffff').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, 'f').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(255, 255, 255, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export interface FontDefinition {
  id: FontPresetId;
  name: string;
  nameGu: string;
  tag: string;
  sansStack: string;
  displayStack: string;
  sampleNote: string;
}

export const FONT_PRESETS: FontDefinition[] = [
  {
    id: 'jakarta',
    name: 'Plus Jakarta + Outfit',
    nameGu: 'પ્લસ જકાર્તા + આઉટફિટ (ડિફોલ્ટ)',
    tag: 'DEFAULT PRO',
    sansStack: '"Plus Jakarta Sans", "Noto Sans Gujarati", system-ui, sans-serif',
    displayStack: '"Outfit", "Noto Sans Gujarati", system-ui, sans-serif',
    sampleNote: 'Balanced geometric fintech clarity',
  },
  {
    id: 'system-apple',
    name: 'Apple SF Pro System',
    nameGu: 'Apple iOS સિસ્ટમ ફોન્ટ',
    tag: 'APPLE OS',
    sansStack: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Noto Sans Gujarati", sans-serif',
    displayStack: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", "Noto Sans Gujarati", sans-serif',
    sampleNote: 'Native iOS / macOS crisp system feel',
  },
  {
    id: 'inter',
    name: 'Inter Clean UI',
    nameGu: 'ઇન્ટર ક્લીન (Pro UI)',
    tag: 'MODERN UI',
    sansStack: '"Inter", "Noto Sans Gujarati", system-ui, sans-serif',
    displayStack: '"Inter", "Noto Sans Gujarati", system-ui, sans-serif',
    sampleNote: 'Ultra-legible numbers & clean dashboards',
  },
  {
    id: 'poppins',
    name: 'Poppins Rounded',
    nameGu: 'પોપિન્સ રાઉન્ડેડ',
    tag: 'FRIENDLY',
    sansStack: '"Poppins", "Noto Sans Gujarati", system-ui, sans-serif',
    displayStack: '"Poppins", "Noto Sans Gujarati", system-ui, sans-serif',
    sampleNote: 'Smooth rounded geometric proportions',
  },
  {
    id: 'outfit',
    name: 'Outfit Studio',
    nameGu: 'આઉટફિટ બોલ્ડ સ્ટુડિયો',
    tag: 'DISPLAY',
    sansStack: '"Outfit", "Noto Sans Gujarati", system-ui, sans-serif',
    displayStack: '"Outfit", "Noto Sans Gujarati", system-ui, sans-serif',
    sampleNote: 'Sleek futuristic headings & cards',
  },
  {
    id: 'dm-sans',
    name: 'DM Sans Minimal',
    nameGu: 'ડીએમ સાન્સ મિનિમલ',
    tag: 'MINIMAL',
    sansStack: '"DM Sans", "Noto Sans Gujarati", system-ui, sans-serif',
    displayStack: '"DM Sans", "Noto Sans Gujarati", system-ui, sans-serif',
    sampleNote: 'Airy minimalist Apple-style typography',
  },
  {
    id: 'space-grotesk',
    name: 'Space Grotesk Quant',
    nameGu: 'સ્પેસ ગ્રોટેસ્ક (ટર્મિનલ)',
    tag: 'QUANT DESK',
    sansStack: '"Space Grotesk", "Noto Sans Gujarati", system-ui, sans-serif',
    displayStack: '"Space Grotesk", "Noto Sans Gujarati", system-ui, sans-serif',
    sampleNote: 'Sharp technical institutional style',
  },
  {
    id: 'manrope',
    name: 'Manrope Crisp',
    nameGu: 'મેનરોપ ક્રિસ્પ',
    tag: 'EDITORIAL',
    sansStack: '"Manrope", "Noto Sans Gujarati", system-ui, sans-serif',
    displayStack: '"Manrope", "Noto Sans Gujarati", system-ui, sans-serif',
    sampleNote: 'Compact modern precision typography',
  },
  {
    id: 'playfair',
    name: 'Playfair Luxury Gold',
    nameGu: 'પ્લેફેર ગોલ્ડ એડિટોરિયલ',
    tag: 'LUXURY',
    sansStack: '"Plus Jakarta Sans", "Noto Sans Gujarati", system-ui, sans-serif',
    displayStack: '"Playfair Display", "Noto Sans Gujarati", Georgia, serif',
    sampleNote: 'Classic bullion serif headings + clean body',
  },
  {
    id: 'jetbrains-mono',
    name: 'JetBrains Terminal Mono',
    nameGu: 'જેટબ્રેઇન્સ મોનો ટર્મિનલ',
    tag: 'FULL MONO',
    sansStack: '"JetBrains Mono", "Noto Sans Gujarati", ui-monospace, monospace',
    displayStack: '"JetBrains Mono", "Noto Sans Gujarati", ui-monospace, monospace',
    sampleNote: 'Full quantitative trading terminal typeface',
  },
];

export function getFontDefinition(fontId?: string): FontDefinition {
  return FONT_PRESETS.find((f) => f.id === fontId) || FONT_PRESETS[0];
}
