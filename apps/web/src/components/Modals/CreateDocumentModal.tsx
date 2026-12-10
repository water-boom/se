import { useState } from 'react';
import { generateJSON } from '@tiptap/core';
import MarkdownIt from 'markdown-it';
import { buildContentExtensions } from '../Editor/extensions';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Input } from '../ui';

const markdown = new MarkdownIt({ html: false, breaks: true });
const templates = {
  meeting: { label: '会议纪要', body: '## 议题\n\n## 讨论与结论\n\n## 后续行动\n\n- 负责人和截止日期' },
  project: { label: '项目计划', body: '## 目标\n\n## 里程碑\n\n## 风险与依赖' },
};

interface Props {
  initialTitle: string;
  busy: boolean;
  onClose: () => void;
  onCreate: (title: string, initialAst?: Record<string, any>) => Promise<void>;
}

export function CreateDocumentModal({ initialTitle, busy, onClose, onCreate }: Props) {
  const [title, setTitle] = useState(initialTitle);
  const [source, setSource] = useState<'blank' | 'import' | keyof typeof templates>('blank');
  const [file, setFile] = useState<File | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const submitting = busy || preparing;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !submitting) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogTitle>新建文稿</DialogTitle>
        <DialogDescription>选择文稿的初始内容。</DialogDescription>
        <form className="space-y-4" onSubmit={async (event) => {
          event.preventDefault();
          if (submitting || !title.trim() || (source === 'import' && !file)) return;
          setPreparing(true);
          setError('');
          try {
            const body = source === 'blank' ? '' : source === 'import' ? await file!.text() : templates[source].body;
            if (source === 'import' && !body.trim()) throw new Error('Markdown 文件为空');
            const ast = body ? generateJSON(markdown.render(body), buildContentExtensions()) : undefined;
            await onCreate(title.trim(), ast);
          } catch (err) {
            setError(err instanceof Error ? err.message : '创建失败，请稍后重试');
          } finally {
            setPreparing(false);
          }
        }}>
          <label className="block space-y-1 text-sm">
            <span>标题</span>
            <Input value={title} maxLength={200} required onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="block space-y-1 text-sm">
            <span>初始内容</span>
            <select className="nt-input w-full" value={source} onChange={(event) => setSource(event.target.value as typeof source)}>
              <option value="blank">空白文稿</option>
              {Object.entries(templates).map(([key, template]) => <option key={key} value={key}>{template.label}</option>)}
              <option value="import">导入 Markdown</option>
            </select>
          </label>
          {source === 'import' && (
            <input type="file" aria-label="Markdown 文件" accept=".md,.markdown,text/markdown" required
              onChange={(event) => setFile(event.target.files?.[0] || null)} />
          )}
          {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={submitting} onClick={onClose}>取消</Button>
            <Button type="submit" disabled={submitting || (source === 'import' && !file)}>创建文稿</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
