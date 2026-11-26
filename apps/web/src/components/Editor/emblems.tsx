import React from 'react';
import {
  Compass,
  Layers,
  Shield,
  LayoutGrid,
  Orbit,
  BookOpen,
  FileText,
} from 'lucide-react';

export interface GeometricEmblemOption {
  id: string;
  value: string;
  label: string;
}

export const GEOMETRIC_EMBLEMS: GeometricEmblemOption[] = [
  { id: 'folio', value: 'emblem:folio', label: '手稿' },
  { id: 'compass', value: 'emblem:compass', label: '指南' },
  { id: 'layers', value: 'emblem:layers', label: '架构' },
  { id: 'matrix', value: 'emblem:matrix', label: '矩阵' },
  { id: 'orbit', value: 'emblem:orbit', label: '协同' },
  { id: 'shield', value: 'emblem:shield', label: '治理' },
];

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
      return <BookOpen size={size} strokeWidth={1.5} className={className} />;
    case 'emblem:compass':
      return <Compass size={size} strokeWidth={1.5} className={className} />;
    case 'emblem:layers':
      return <Layers size={size} strokeWidth={1.5} className={className} />;
    case 'emblem:matrix':
      return <LayoutGrid size={size} strokeWidth={1.5} className={className} />;
    case 'emblem:orbit':
      return <Orbit size={size} strokeWidth={1.5} className={className} />;
    case 'emblem:shield':
      return <Shield size={size} strokeWidth={1.5} className={className} />;
    default:
      return (
        <span
          className={`leading-none select-none inline-flex items-center justify-center ${className}`}
          style={{ fontSize: Math.max(12, size) }}
        >
          {icon}
        </span>
      );
  }
};
