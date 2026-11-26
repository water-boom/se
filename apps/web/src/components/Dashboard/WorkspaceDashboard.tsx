import React, { useState, useEffect } from 'react';
import {
  BookOpen,
  Users,
  Star,
  HardDrive,
  Plus,
  Settings,
  Search,
  Clock,
  ChevronRight,
  ArrowUpRight,
  FolderTree,
  PanelLeftOpen,
} from 'lucide-react';
import { kbStore, ExtendedDocNode } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { SettingsTab } from '../Settings/SettingsModal';
import { DocEmblemIcon } from '../Editor/emblems';

export interface WorkspaceDashboardProps {
  onSelectDoc: (docId: string) => void;
  onOpenSettings?: (tab?: SettingsTab) => void;
  onOpenSearch?: () => void;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
}

export const WorkspaceDashboard: React.FC<WorkspaceDashboardProps> = ({
  onSelectDoc,
  onOpenSettings,
  onOpenSearch,
  onToggleSidebar,
  isSidebarOpen = true,
}) => {
  const activeWorkspace = kbStore.getActiveWorkspace();
  const currentUser = apiClient.getCurrentUser();

  const [allDocs, setAllDocs] = useState<ExtendedDocNode[]>([]);
  const [rootDocs, setRootDocs] = useState<ExtendedDocNode[]>([]);
  const [favorites, setFavorites] = useState<ExtendedDocNode[]>([]);
  const [membersCount, setMembersCount] = useState<number>(1);
  const [storageUsed, setStorageUsed] = useState<string>('0 MB');
  const [storagePercentage, setStoragePercentage] = useState<number>(0);
  const [isCreatingRoot, setIsCreatingRoot] = useState(false);

  // Time-aware greeting
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return '早上好';
    if (hour >= 12 && hour < 18) return '下午好';
    return '晚上好';
  };

  const syncDashboardData = () => {
    const tree = kbStore.getTree();
    setRootDocs([...tree]);
    const flattened = kbStore.getAllDocs();
    setAllDocs([...flattened]);
    setFavorites([...kbStore.getFavorites()]);

    if (activeWorkspace) {
      const members = kbStore.getMembers(activeWorkspace.id);
      setMembersCount(members.length > 0 ? members.length : 1);
    }
  };

  useEffect(() => {
    syncDashboardData();
    const unsub = kbStore.subscribe(syncDashboardData);

    // Fetch storage stats asynchronously only when authenticated
    if (activeWorkspace?.id && apiClient.getToken()) {
      kbStore.getStorageStats(activeWorkspace.id).then((stats) => {
        const mb = (stats.totalBytes / (1024 * 1024)).toFixed(1);
        setStorageUsed(`${mb} MB`);
        setStoragePercentage(stats.usedPercentage);
      }).catch(() => {});
    }

    return () => unsub();
  }, [activeWorkspace?.id]);

  const handleCreateRootDoc = async () => {
    if (isCreatingRoot) return;
    setIsCreatingRoot(true);
    try {
      const newDoc = await kbStore.createDoc('新建知识库');
      if (newDoc?.id) {
        onSelectDoc(newDoc.id);
      }
    } finally {
      setIsCreatingRoot(false);
    }
  };

  const handleToggleFavorite = (e: React.MouseEvent, docId: string) => {
    e.stopPropagation();
    kbStore.toggleFavorite(docId);
  };

  const formatRelativeTime = (timeStr?: string) => {
    if (!timeStr) return '刚刚';
    try {
      const diff = Date.now() - new Date(timeStr).getTime();
      const mins = Math.floor(diff / 60000);
      if (mins < 1) return '刚刚';
      if (mins < 60) return `${mins} 分钟前`;
      const hours = Math.floor(mins / 60);
      if (hours < 24) return `${hours} 小时前`;
      const days = Math.floor(hours / 24);
      if (days < 7) return `${days} 天前`;
      return new Date(timeStr).toLocaleDateString();
    } catch {
      return '刚刚';
    }
  };

  // Recent edited stream: top 6 docs sorted by updatedAt DESC
  const recentDocs = [...allDocs]
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, 6);

  // Favorite docs resolved
  const favoriteDocs = favorites
    .map((fav) => kbStore.findDoc(fav.id) || fav)
    .filter(Boolean);

  const metrics = [
    { label: '文档总数', value: allDocs.length, unit: '篇', icon: BookOpen, tone: 'green', hint: '团队共同沉淀的知识' },
    { label: '团队成员', value: membersCount, unit: '人', icon: Users, tone: 'blue', hint: '让协作发生', action: () => onOpenSettings?.('members') },
    { label: '我的收藏', value: favoriteDocs.length, unit: '篇', icon: Star, tone: 'amber', hint: '常用内容，随手可达' },
    { label: '存储用量', value: storageUsed, unit: '', icon: HardDrive, tone: 'violet', hint: `已使用空间配额的 ${storagePercentage.toFixed(1)}%`, action: () => onOpenSettings?.('storage') },
  ];
  const dateLabel = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date());
  const excerpt = (doc: ExtendedDocNode) => doc.contentMd?.replace(/[#*`>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 72) || '点击进入文档，继续阅读或记录新的想法。';

  return (
    <div className="sn-dashboard">
      <header className={`sn-dashboard-top ${!isSidebarOpen ? 'sidebar-is-closed' : ''}`}>
        <div className="sn-dashboard-breadcrumb"><span>工作空间</span><ChevronRight size={13} /><strong>概览</strong></div>
        <div className="sn-top-actions"><span className="sn-today">{dateLabel}</span><button className="sn-icon-button" aria-label="空间设置" onClick={() => onOpenSettings?.('general')}><Settings size={17} /></button></div>
      </header>
      <div className="sn-dashboard-content">
        <section className="sn-welcome">
          <div className="sn-welcome-copy">
            <p className="sn-eyebrow"><span className="sn-tiny-sun" />{getGreeting()}，{currentUser?.username || '团队成员'}</p>
            <h1 className="font-serif-editorial">让好想法，<br />成为团队的<span>共同知识。</span></h1>
            <p className="sn-welcome-description">从一篇文稿开始。记录灵感、沉淀架构，<br className="sn-desktop-break" />在静谧纸墨间与团队持续协作。</p>
            <div className="sn-welcome-actions">
              <button className="sn-button sn-button-primary" disabled={isCreatingRoot} onClick={handleCreateRootDoc}><Plus size={16} />{isCreatingRoot ? '正在创建…' : '新建文稿'}</button>
              {onOpenSearch && <button className="sn-button sn-button-quiet" onClick={onOpenSearch}><Search size={15} />全局检索<ArrowUpRight size={14} /></button>}
            </div>
          </div>
          <div className="sn-welcome-art" aria-hidden="true">
            <svg
              className="w-full h-full max-h-[180px] select-none"
              viewBox="0 0 260 190"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path d="M20 154 Q 90 105, 160 128 T 250 86" stroke="var(--nt-line-strong)" strokeWidth="1" />
              <path d="M20 132 Q 100 84, 172 108 T 250 64" stroke="var(--nt-line)" strokeWidth="1" />
              <rect x="76" y="24" width="128" height="138" rx="9" fill="var(--nt-subtle-bg)" stroke="var(--nt-line-strong)" strokeWidth="1" transform="rotate(6 140 93)" />
              <rect x="52" y="18" width="134" height="146" rx="9" fill="var(--nt-surface)" stroke="var(--nt-line-strong)" strokeWidth="1" />
              <rect x="66" y="32" width="26" height="26" rx="6" fill="var(--nt-accent-soft)" stroke="var(--nt-accent-border)" strokeWidth="1" />
              <rect x="73" y="39" width="12" height="12" rx="1.5" stroke="var(--nt-accent)" strokeWidth="1.3" />
              <line x1="77" y1="39" x2="77" y2="51" stroke="var(--nt-accent)" strokeWidth="1.2" />
              <rect x="100" y="36" width="66" height="6" rx="3" fill="var(--nt-ink)" opacity="0.82" />
              <rect x="100" y="46" width="42" height="4.5" rx="2.25" fill="var(--nt-muted)" opacity="0.5" />
              <rect x="66" y="74" width="106" height="4.5" rx="2.25" fill="var(--nt-line-strong)" />
              <rect x="66" y="85" width="94" height="4.5" rx="2.25" fill="var(--nt-line-strong)" />
              <rect x="66" y="96" width="102" height="4.5" rx="2.25" fill="var(--nt-line-strong)" />
              <rect x="66" y="107" width="70" height="4.5" rx="2.25" fill="var(--nt-line-strong)" />
              <line x1="66" y1="126" x2="172" y2="126" stroke="var(--nt-line)" strokeWidth="1" />
              <circle cx="72" cy="138" r="3.5" fill="var(--nt-status-ready)" />
              <rect x="82" y="135.5" width="44" height="5" rx="2.5" fill="var(--nt-muted)" opacity="0.55" />
              <circle cx="166" cy="138" r="3.5" fill="var(--nt-accent)" />
            </svg>
          </div>
        </section>

        <section className="sn-metrics" aria-label="工作空间统计">
          {metrics.map(({ label, value, unit, icon: Icon, tone, hint, action }) => (
            <button
              key={label}
              type="button"
              className={`sn-metric sn-tone-${tone} ${action ? 'cursor-pointer' : ''}`}
              onClick={action}
              disabled={!action}
            >
              <div className="sn-metric-top">
                <span>{label}</span>
                <span className="flex items-center gap-1">
                  {action && <ArrowUpRight size={13} className="text-[var(--nt-subtle)]" />}
                  <span className="sn-metric-icon"><Icon size={17} /></span>
                </span>
              </div>
              <div className="sn-metric-value">{value}<span>{unit}</span></div>
              <p>{hint}</p>
            </button>
          ))}
        </section>

        {favoriteDocs.length > 0 && <section className="sn-favorites-section">
          <div className="sn-section-heading"><div><span className="sn-section-kicker font-mono-tabular">KEEP CLOSE</span><h2>星标文稿<span className="sn-count font-mono-tabular">{favoriteDocs.length}</span></h2></div><Star size={16} className="text-[var(--nt-accent)]" /></div>
          <div className="sn-favorites-grid">{favoriteDocs.map(doc => <article className="sn-favorite-card" key={doc.id}>
            <button className="sn-favorite-open" onClick={() => onSelectDoc(doc.id)}><span className="sn-doc-icon"><DocEmblemIcon icon={doc.icon} size={17} /></span><span className="sn-favorite-copy"><strong>{doc.title || '无标题文稿'}</strong><span>{formatRelativeTime(doc.updatedAt)}更新</span></span><ArrowUpRight size={17} /></button>
            <button className="sn-favorite-star" onClick={event => handleToggleFavorite(event, doc.id)} title="取消收藏"><Star size={14} fill="currentColor" /></button>
          </article>)}</div>
        </section>}

        <div className="sn-dashboard-grid">
          <section className="sn-library-section">
            <div className="sn-section-heading"><div><span className="sn-section-kicker font-mono-tabular">YOUR LIBRARY</span><h2>我的知识库<span className="sn-count font-mono-tabular">{rootDocs.length}</span></h2></div><button className="sn-text-button" onClick={handleCreateRootDoc} disabled={isCreatingRoot}><Plus size={14} />新建</button></div>
            <div className="sn-library-grid">{rootDocs.map((root, index) => <button key={root.id} className={`sn-library-card sn-library-tone-${index % 4}`} onClick={() => onSelectDoc(root.id)}>
              <div className="sn-library-card-top"><span className="sn-library-icon"><DocEmblemIcon icon={root.icon} size={18} /></span><ArrowUpRight size={16} /></div>
              <h3>{root.title || '无标题知识库'}</h3><p>{excerpt(root)}</p>
              <div className="sn-library-card-footer font-mono-tabular"><span>{root.children?.length || 0} 篇子文档</span><span>{formatRelativeTime(root.updatedAt)}</span></div>
            </button>)}
              <button className="sn-library-create" onClick={handleCreateRootDoc} disabled={isCreatingRoot}><span><Plus size={20} /></span><strong>为下一个想法留一页</strong><p>创建你的新知识库</p></button>
            </div>
          </section>
          <aside className="sn-recent-section">
            <div className="sn-section-heading"><div><span className="sn-section-kicker font-mono-tabular">RECENT ACTIVITY</span><h2>最近编辑</h2></div><Clock size={16} /></div>
            <div className="sn-recent-list">{recentDocs.length ? recentDocs.map(doc => <button className="sn-recent-row" key={doc.id} onClick={() => onSelectDoc(doc.id)}><span className="sn-recent-icon"><DocEmblemIcon icon={doc.icon} size={15} /></span><span><strong>{doc.title || '无标题文稿'}</strong><small>{formatRelativeTime(doc.updatedAt)}更新</small></span><ChevronRight size={14} /></button>) : <div className="sn-empty-state"><BookOpen size={26} strokeWidth={1.25} /><p>这里会记住你的创作足迹</p><span>打开或新建一篇文稿开始吧</span></div>}</div>
            <div className="sn-workspace-note"><span className="sn-workspace-note-icon"><FolderTree size={17} /></span><div><strong>{activeWorkspace?.name || '我的工作空间'}</strong><p>好内容，值得一起积累。</p></div></div>
          </aside>
        </div>
        {!isSidebarOpen && onToggleSidebar && <button className="sn-mobile-library" onClick={onToggleSidebar}><PanelLeftOpen size={16} />打开目录与收藏<ChevronRight size={15} /></button>}
      </div>
    </div>
  );
};
