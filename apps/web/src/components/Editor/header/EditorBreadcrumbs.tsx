import React from 'react';
import { ChevronRight, PanelLeftOpen } from 'lucide-react';
import { BreadcrumbItem } from '../../../services/knowledgeBaseStore';
import { Button } from '../../ui';

export interface EditorBreadcrumbsProps {
  workspaceName: string;
  documentTitle: string;
  ancestorPages: BreadcrumbItem[];
  isSidebarOpen: boolean;
  isFocusMode: boolean;
  onToggleSidebar?: () => void;
  onNavigateHome?: () => void;
  onSelectDoc?: (docId: string) => void;
}

export const EditorBreadcrumbs: React.FC<EditorBreadcrumbsProps> = ({
  workspaceName,
  documentTitle,
  ancestorPages,
  isSidebarOpen,
  isFocusMode,
  onToggleSidebar,
  onNavigateHome,
  onSelectDoc,
}) => (
  <div className="noter-docbar-start">
    {!isSidebarOpen && !isFocusMode && onToggleSidebar && (
      <Button
        variant="ghost"
        size="icon"
        onClick={onToggleSidebar}
        aria-expanded={isSidebarOpen}
        aria-controls="noter-left-sidebar"
        aria-label="展开侧边栏"
        title="展开侧边栏"
        className="noter-docbar-control"
      >
        <PanelLeftOpen size={17} aria-hidden="true" />
      </Button>
    )}
    <nav aria-label="文档面包屑导航" className="noter-docbar-path">
      <ol>
        {onNavigateHome && (
          <li className="noter-docbar-ancestor">
            <button type="button" onClick={onNavigateHome} title={`返回 ${workspaceName} 门户`}>
              {workspaceName}
            </button>
          </li>
        )}
        {onSelectDoc && ancestorPages.length > 0 && (
          <li className="noter-docbar-ancestor">
            <ChevronRight size={12} aria-hidden="true" />
            <button
              type="button"
              onClick={() => onSelectDoc(ancestorPages[ancestorPages.length - 1].id)}
              title={ancestorPages[ancestorPages.length - 1].title}
            >
              {ancestorPages[ancestorPages.length - 1].title}
            </button>
          </li>
        )}
        <li aria-current="page" className="noter-docbar-current" title={documentTitle}>
          <ChevronRight size={12} aria-hidden="true" className="noter-docbar-path-arrow" />
          <span className="truncate">{documentTitle}</span>
        </li>
      </ol>
    </nav>
  </div>
);
