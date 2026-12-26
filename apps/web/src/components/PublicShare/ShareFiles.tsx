import { useEffect, useRef, useState } from 'react';
import type { AttachmentDto } from '@syncnote/shared';
import { ChevronDown, Download, FileText, Paperclip, Printer } from 'lucide-react';
import { AttachmentPreview } from '../Files/AttachmentPreview';
import { getShareAttachmentUrl, listShareAttachments, shareHeaders } from '../../services/publicShare';
import { API_BASE_URL } from '../../services/apiClient';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui';
import { formatShareFileSize } from './shareReaderHelpers';

const formats = [
  { key: 'pdf', title: 'PDF' },
  { key: 'docx', title: 'Word' },
  { key: 'markdown', title: 'Markdown' },
  { key: 'html', title: 'HTML' },
] as const;

interface PublicFileProps {
  token: string;
  docId: string;
}

// These components are mounted only in an export-enabled, verified share, keyed by chapter.
export function ShareExport({ token, docId, title }: PublicFileProps & { title: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const exportFile = async (format: typeof formats[number]['key']) => {
    if (busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(API_BASE_URL + '/documents/' + encodeURIComponent(docId) + '/export?format=' + format, {
        headers: shareHeaders(token), signal: controller.signal,
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        const reason = Array.isArray(payload?.message) ? payload.message.join('；') : payload?.message;
        throw new Error(reason || (response.status === 429 ? '操作过于频繁，请稍后重试' : '导出失败或分享权限已失效'));
      }
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = (title || 'noter-share-doc') + '.' + (format === 'markdown' ? 'md' : format);
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      if (!controller.signal.aborted) setError(formatApiErrorMessage(err, '导出失败'));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" disabled={busy} className="h-11 min-w-11 px-2 sm:h-8" aria-label="导出当前页">
            <Download size={17} aria-hidden="true" className={busy ? 'animate-pulse' : ''} />
            <span className="hidden min-[470px]:inline">{busy ? '导出中…' : '导出'}</span>
            <ChevronDown size={13} aria-hidden="true" className="hidden min-[470px]:block" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" aria-label="导出当前页">
          {formats.map(({ key, title: label }) => (
            <DropdownMenuItem key={key} onSelect={() => void exportFile(key)}>
              <FileText size={15} aria-hidden="true" />{label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => window.print()}>
            <Printer size={15} aria-hidden="true" />打印本页
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {error && (
        <div role="alert" className="absolute inset-x-0 top-full flex items-center justify-center gap-3 border-b border-line bg-surface p-3 text-xs text-status-danger">
          {error}<Button variant="ghost" onClick={() => setError('')}>关闭</Button>
        </div>
      )}
    </>
  );
}

export function ShareAttachments({ token, docId }: PublicFileProps) {
  const [files, setFiles] = useState<AttachmentDto[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [revision, setRevision] = useState(0);
  const active = useRef(false);

  useEffect(() => {
    let current = true;
    active.current = true;
    setError('');
    void listShareAttachments(token, docId)
      .then((results) => { if (current) setFiles(results); })
      .catch((err) => { if (current) setError(formatApiErrorMessage(err, '附件列表读取失败')); });
    return () => {
      current = false;
      active.current = false;
    };
  }, [token, docId, revision]);

  const download = async (file: AttachmentDto) => {
    if (busy) return;
    setError('');
    setBusy(file.id);
    try {
      const href = await getShareAttachmentUrl(token, file.id);
      if (!active.current) return;
      const link = document.createElement('a');
      link.href = href;
      link.download = file.filename;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    } catch (err) {
      setError(formatApiErrorMessage(err, '下载附件失败'));
    } finally {
      setBusy('');
    }
  };

  if (!files.length && !error) return null;
  return (
    <section className="mt-7 border-t border-line pt-5 print:hidden" aria-label="分享附件">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <Paperclip size={15} className="text-accent" aria-hidden="true" />文档附件
      </h2>
      {error && (
        <p role="alert" className="text-[13px] text-status-danger">
          {error}{!files.length && <Button variant="ghost" onClick={() => setRevision((n) => n + 1)}>重新读取</Button>}
        </p>
      )}
      <ul className="divide-y divide-line">
        {files.map((file) => (
          <li key={file.id} className="flex items-center gap-2">
            <AttachmentPreview file={file} shareToken={token} className="flex-1" />
            <button type="button" disabled={Boolean(busy)} onClick={() => void download(file)}
              className="flex min-h-11 shrink-0 items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-hover disabled:opacity-60">
              <span className="sr-only">下载 {file.filename}</span>
              <span className="text-xs text-ink-muted">{file.id === busy ? '正在下载…' : formatShareFileSize(file.fileSize)}</span>
              <Download size={15} aria-hidden="true" className="shrink-0 text-ink-muted" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
