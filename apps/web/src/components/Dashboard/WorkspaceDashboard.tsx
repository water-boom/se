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
  Check,
  FileText,
  FolderOpen,
  FolderTree,
  PanelLeftOpen,
} from 'lucide-react';
import { kbStore, ExtendedDocNode } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { SettingsTab } from '../Settings/SettingsModal';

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

    // Fetch storage stats asynchronously
    if (activeWorkspace?.id) {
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
            <h1>让好想法，<br />成为团队的<span>共同知识。</span></h1>
            <p className="sn-welcome-description">从一篇文档开始。记录灵感、整理经验，<br className="sn-desktop-break" />与团队一起，让知识持续生长。</p>
            <div className="sn-welcome-actions">
              <button className="sn-button sn-button-primary" disabled={isCreatingRoot} onClick={handleCreateRootDoc}><Plus size={17} />{isCreatingRoot ? '正在创建…' : '新建知识库'}</button>
              {onOpenSearch && <button className="sn-button sn-button-quiet" onClick={onOpenSearch}><Search size={16} />查找文档<ArrowUpRight size={14} /></button>}
            </div>
          </div>
          <div className="sn-welcome-art" aria-hidden="true">
            <div className="sn-art-orbit" /><div className="sn-art-paper sn-art-paper-back" />
            <div className="sn-art-paper sn-art-paper-front"><span className="sn-art-document-icon"><BookOpen size={24} /></span><span className="sn-art-label">TEAM KNOWLEDGE</span><strong>把经验，写成下一步。</strong><i /><i /><i /><div className="sn-art-paper-footer"><span>记录 · 连接 · 共创</span><span className="sn-art-check"><Check size={13} /></span></div></div>
            <span className="sn-art-spark sn-art-spark-one">✳</span><span className="sn-art-spark sn-art-spark-two">✧</span>
            <div className="sn-art-note"><span className="sn-art-note-icon"><Users size={15} /></span><span>一个团队，更多可能</span></div>
          </div>
        </section>

        <section className="sn-metrics" aria-label="工作空间统计">
          {metrics.map(({ label, value, unit, icon: Icon, tone, hint, action }) => <button key={label} type="button" className={`sn-metric sn-tone-${tone}`} onClick={action} disabled={!action}>
            <div className="sn-metric-top"><span>{label}</span><span className="sn-metric-icon"><Icon size={17} /></span></div>
            <div className="sn-metric-value">{value}<span>{unit}</span></div><p>{hint}</p>
          </button>)}
        </section>

        {favoriteDocs.length > 0 && <section className="sn-favorites-section">
          <div className="sn-section-heading"><div><span className="sn-section-kicker">KEEP CLOSE</span><h2>随时回到重要的内容<span className="sn-count">{favoriteDocs.length}</span></h2></div><Star size={18} className="sn-star-accent" /></div>
          <div className="sn-favorites-grid">{favoriteDocs.map(doc => <article className="sn-favorite-card" key={doc.id}>
            <button className="sn-favorite-open" onClick={() => onSelectDoc(doc.id)}><span className="sn-doc-icon">{doc.icon || <FileText size={20} />}</span><span className="sn-favorite-copy"><strong>{doc.title || '无标题文档'}</strong><span>{formatRelativeTime(doc.updatedAt)}更新</span></span><ArrowUpRight size={17} /></button>
            <button className="sn-favorite-star" onClick={event => handleToggleFavorite(event, doc.id)} title="取消收藏"><Star size={15} fill="currentColor" /></button>
          </article>)}</div>
        </section>}

        <div className="sn-dashboard-grid">
          <section className="sn-library-section">
            <div className="sn-section-heading"><div><span className="sn-section-kicker">YOUR LIBRARY</span><h2>我的知识库<span className="sn-count">{rootDocs.length}</span></h2></div><button className="sn-text-button" onClick={handleCreateRootDoc} disabled={isCreatingRoot}><Plus size={14} />新建</button></div>
            <div className="sn-library-grid">{rootDocs.map((root, index) => <button key={root.id} className={`sn-library-card sn-library-tone-${index % 4}`} onClick={() => onSelectDoc(root.id)}>
              <div className="sn-library-card-top"><span className="sn-library-icon">{root.icon || <FolderOpen size={24} strokeWidth={1.5} />}</span><ArrowUpRight size={17} /></div>
              <h3>{root.title || '无标题知识库'}</h3><p>{excerpt(root)}</p>
              <div className="sn-library-card-footer"><span>{root.children?.length || 0} 篇子文档</span><span>{formatRelativeTime(root.updatedAt)}</span></div>
            </button>)}
              <button className="sn-library-create" onClick={handleCreateRootDoc} disabled={isCreatingRoot}><span><Plus size={22} /></span><strong>为下一个想法留一页</strong><p>创建你的新知识库</p></button>
            </div>
          </section>
          <aside className="sn-recent-section">
            <div className="sn-section-heading"><div><span className="sn-section-kicker">PICK UP WHERE YOU LEFT OFF</span><h2>最近编辑</h2></div><Clock size={17} /></div>
            <div className="sn-recent-list">{recentDocs.length ? recentDocs.map(doc => <button className="sn-recent-row" key={doc.id} onClick={() => onSelectDoc(doc.id)}><span className="sn-recent-icon">{doc.icon || <FileText size={17} />}</span><span><strong>{doc.title || '无标题文档'}</strong><small>{formatRelativeTime(doc.updatedAt)}更新</small></span><ChevronRight size={14} /></button>) : <div className="sn-empty-state"><BookOpen size={28} strokeWidth={1.25} /><p>这里会记住你的创作足迹</p><span>打开或新建一篇文档开始吧</span></div>}</div>
            <div className="sn-workspace-note"><span className="sn-workspace-note-icon"><FolderTree size={18} /></span><div><strong>{activeWorkspace?.name || '我的工作空间'}</strong><p>好内容，值得一起积累。</p></div></div>
          </aside>
        </div>
        {!isSidebarOpen && onToggleSidebar && <button className="sn-mobile-library" onClick={onToggleSidebar}><PanelLeftOpen size={16} />打开目录与收藏<ChevronRight size={15} /></button>}
      </div>
    </div>
  );
};
