import React from 'react';
import {
  Compass,
  Layers,
  Shield,
  LayoutGrid,
  Orbit,
  BookOpen,
  FileText,
  Lightbulb,
  Rocket,
  DraftingCompass,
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

const TYPOGRAPHIC_SYMBOLS = new Set(['§', '◆', '❖', '✦', '◎', '△']);

export const DocEmblemIcon: React.FC<{
  icon?: string | null;
  size?: number;
  className?: string;
}> = ({ icon, size = 15, className = '' }) => {
  if (!icon || icon === '📄') {
    return <FileText size={size} strokeWidth={1.5} className={className} />;
  }

  switch (icon) {
    case 'emblem:folio':
    case '👋':
    case '📚':
    case '📖':
    case '📝':
      return <BookOpen size={size} strokeWidth={1.5} className={className} />;
    case 'emblem:compass':
    case '🎯':
    case '🧭':
      return <Compass size={size} strokeWidth={1.5} className={className} />;
    case 'emblem:layers':
    case '🛠️':
    case '⚡':
      return <Layers size={size} strokeWidth={1.5} className={className} />;
    case 'emblem:matrix':
    case '📦':
    case '💻':
      return <LayoutGrid size={size} strokeWidth={1.5} className={className} />;
    case 'emblem:orbit':
    case '🌐':
      return <Orbit size={size} strokeWidth={1.5} className={className} />;
    case 'emblem:shield':
    case '🔒':
      return <Shield size={size} strokeWidth={1.5} className={className} />;
    case '💡':
      return <Lightbulb size={size} strokeWidth={1.5} className={className} />;
    case '🚀':
      return <Rocket size={size} strokeWidth={1.5} className={className} />;
    case '📐':
      return <DraftingCompass size={size} strokeWidth={1.5} className={className} />;
    default:
      if (TYPOGRAPHIC_SYMBOLS.has(icon)) {
        return (
          <span
            className={`font-serif-editorial leading-none select-none inline-flex items-center justify-center ${className}`}
            style={{ fontSize: Math.max(12, size) }}
          >
            {icon}
          </span>
        );
      }
      return <FileText size={size} strokeWidth={1.5} className={className} />;
  }
};
