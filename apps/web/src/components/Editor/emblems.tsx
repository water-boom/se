import type { FC } from 'react';
import {
  BookOpen,
  ClipboardList,
  Compass,
  DraftingCompass,
  FileText,
  Folder,
  Layers,
  LayoutGrid,
  Lightbulb,
  Megaphone,
  MessageSquare,
  Monitor,
  Orbit,
  Palette,
  Pin,
  Puzzle,
  Rocket,
  Settings2,
  Shield,
  TestTube2,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export interface GeometricEmblemOption {
  id: string;
  value: string;
  label: string;
}

export const GEOMETRIC_EMBLEMS: GeometricEmblemOption[] = [
  { id: 'folio', value: 'emblem:folio', label: '知识页' },
  { id: 'compass', value: 'emblem:compass', label: '指南' },
  { id: 'layers', value: 'emblem:layers', label: '架构' },
  { id: 'matrix', value: 'emblem:matrix', label: '矩阵' },
  { id: 'orbit', value: 'emblem:orbit', label: '协同' },
  { id: 'shield', value: 'emblem:shield', label: '治理' },
];

const MARK_BY_VALUE = new Map<string, LucideIcon>([
  ['emblem:folio', BookOpen],
  ['emblem:compass', Compass],
  ['emblem:layers', Layers],
  ['emblem:matrix', LayoutGrid],
  ['emblem:orbit', Orbit],
  ['emblem:shield', Shield],
  ['📄', FileText],
  ['👋', BookOpen],
  ['📚', BookOpen],
  ['📖', BookOpen],
  ['📝', BookOpen],
  ['🎯', Compass],
  ['🧭', Compass],
  ['🛠', Layers],
  ['⚡', Layers],
  ['📦', LayoutGrid],
  ['💻', LayoutGrid],
  ['🌐', Orbit],
  ['🔒', Shield],
  ['🛡', Shield],
  ['💡', Lightbulb],
  ['🚀', Rocket],
  ['📐', DraftingCompass],
  ['🧪', TestTube2],
  ['⚙', Settings2],
  ['🔧', Wrench],
  ['🎨', Palette],
  ['🖥', Monitor],
  ['👥', Users],
  ['📁', Folder],
  ['📋', ClipboardList],
  ['📌', Pin],
  ['🧩', Puzzle],
  ['💬', MessageSquare],
  ['📣', Megaphone],
]);

const segmenter =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const glyphBase = /^[\p{L}\p{N}\p{P}\p{S}]/u;
const invisibleOrReplacement = /[\p{C}\p{Z}\uFFFD]/u;
const emojiFormatting = /[\u200D\u{E0020}-\u{E007F}]/gu;
const legacySingleGlyph = /^(?:[\p{L}\p{N}\p{P}\p{S}]\p{M}*|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\p{M}\p{Emoji_Modifier}]*(?:\u200D\p{Extended_Pictographic}[\p{M}\p{Emoji_Modifier}]*)*[\u{E0020}-\u{E007F}]*)$/u;

function isSingleVisibleGlyph(value: string): boolean {
  if (!glyphBase.test(value) || invisibleOrReplacement.test(value.replace(emojiFormatting, ''))) return false;
  if (!segmenter) return legacySingleGlyph.test(value);
  return segmenter.segment(value)[Symbol.iterator]().next().value?.segment === value;
}

export const DocEmblemIcon: FC<{
  icon?: string | null;
  size?: number;
  className?: string;
}> = ({ icon, size = 15, className = '' }) => {
  // Permit one real glyph, including combined emoji, not URLs, names or unbounded text.
  const value = typeof icon === 'string' && icon.length <= 32 ? icon.trim() : '';
  const Mark = MARK_BY_VALUE.get(value.replace(/[\uFE0E\uFE0F]/g, ''));
  if (Mark) return <Mark aria-hidden="true" size={size} strokeWidth={1.5} className={className} />;
  if (isSingleVisibleGlyph(value)) {
    return (
      <span
        aria-hidden="true"
        className={'inline-flex shrink-0 select-none items-center justify-center overflow-hidden leading-none ' + className}
        style={{ width: size, height: size, fontSize: size }}
      >
        {value}
      </span>
    );
  }
  return <FileText aria-hidden="true" size={size} strokeWidth={1.5} className={className} />;
};
