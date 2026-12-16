import { useEffect, useState } from 'react';
import { kbStore } from '../../../services/knowledgeBaseStore';
import { Button, ConfirmDialog, Input } from '../../ui';

export function TagSettings() {
  const [tags, setTags] = useState(() => [...kbStore.getTags()]);
  const [editingId, setEditingId] = useState<string>();
  const [name, setName] = useState('');
  const [color, setColor] = useState('#7c3aed');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string>();

  useEffect(() => kbStore.subscribe(() => setTags([...kbStore.getTags()])), []);

  const reset = () => {
    setEditingId(undefined);
    setName('');
    setColor('#7c3aed');
  };

  const mutate = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存标签失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="min-w-0 space-y-4">
      <header>
        <h3 className="text-lg font-semibold tracking-tight text-ink">空间标签</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">用共同的标签整理文档，帮助成员筛选和发现知识。</p>
      </header>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return;
        void mutate(async () => {
          await kbStore.saveWorkspaceTag(name.trim(), color, editingId);
          reset();
        });
      }}>
        <label className="flex min-w-[120px] flex-1 flex-col gap-1 text-[13px]">
          <span>标签名称</span>
          <Input required value={name} maxLength={50} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-[13px]">
          <span>颜色</span>
          <input className="block h-8 w-9 rounded-md border border-line bg-surface p-0.5" type="color" value={color} onChange={(event) => setColor(event.target.value)} />
        </label>
        <Button type="submit" disabled={busy || !name.trim()}>{editingId ? '保存修改' : '新建标签'}</Button>
        {editingId && <Button type="button" variant="ghost" onClick={reset}>取消</Button>}
      </form>
      {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
      {tags.length === 0 && <p className="border-y border-line py-5 text-[13px] text-ink-muted">还没有标签，可以先创建类别或主题。</p>}
      <ul aria-label="空间标签列表" className="divide-y divide-line border-b border-line">
        {tags.map((tag) => (
          <li key={tag.id} className="flex min-w-0 items-center gap-2 py-2 text-[13px]">
            <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-md" style={{ backgroundColor: tag.color }} />
            <span className="min-w-0 flex-1 break-words">{tag.name}</span>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => {
              setEditingId(tag.id); setName(tag.name); setColor(tag.color);
            }}>编辑</Button>
            <Button size="sm" variant="ghost" className="text-rose-700 dark:text-rose-300" disabled={busy} onClick={() => setDeletingId(tag.id)}>删除</Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog open={Boolean(deletingId)} onOpenChange={(open) => { if (!open) setDeletingId(undefined); }}
        title="删除标签" description="删除后会移除文档上的标签关联。" confirmText="删除标签"
        onConfirm={async () => {
          if (!deletingId) return;
          await mutate(() => kbStore.removeWorkspaceTag(deletingId));
          if (editingId === deletingId) reset();
          setDeletingId(undefined);
        }} />
    </section>
  );
}
