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
    <section className="space-y-4">
      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return;
        void mutate(async () => {
          await kbStore.saveWorkspaceTag(name.trim(), color, editingId);
          reset();
        });
      }}>
        <label className="text-sm">
          <span>标签名称</span>
          <Input required value={name} maxLength={50} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="text-sm">
          <span>颜色</span>
          <input className="block h-9" type="color" value={color} onChange={(event) => setColor(event.target.value)} />
        </label>
        <Button type="submit" disabled={busy || !name.trim()}>{editingId ? '保存修改' : '新建标签'}</Button>
        {editingId && <Button type="button" variant="ghost" onClick={reset}>取消</Button>}
      </form>
      {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
      <ul className="divide-y divide-line">
        {tags.map((tag) => (
          <li key={tag.id} className="flex items-center gap-2 py-2 text-sm">
            <span className="h-3 w-3 rounded-full" style={{ backgroundColor: tag.color }} />
            <span className="flex-1">{tag.name}</span>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => {
              setEditingId(tag.id); setName(tag.name); setColor(tag.color);
            }}>编辑</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDeletingId(tag.id)}>删除</Button>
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
