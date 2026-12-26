import { useEffect, useState } from 'react';
import {
  Download,
  File,
  FileArchive,
  FileCode,
  FileSpreadsheet,
  FileText,
  Film,
  Image,
  Music,
  X,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import { getShareAttachmentUrl } from '../../services/publicShare';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog';

type Attachment = { id: string; filename: string; mimeType: string };
type Props = { file: Attachment; shareToken?: string; disabled?: boolean; className?: string };

export function previewKind({ filename, mimeType }: Pick<Attachment, 'filename' | 'mimeType'>) {
  const mime = mimeType?.split(';')[0].toLowerCase() || '';
  if (/^image\/(png|jpe?g|gif|webp|avif|bmp)$/.test(mime)) return 'image';
  if (mime === 'application/pdf' || /\.pdf$/i.test(filename)) return 'pdf';
  if (
    (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      /\.docx$/i.test(filename)) &&
    !/\.doc$/i.test(filename)
  )
    return 'word';
  if (
    mime.startsWith('text/') ||
    /\.(txt|md|markdown|log|csv|tsv|json|xml|yaml|yml|sql|java|py|js|ts|css|html)$/i.test(filename) ||
    /^application\/(json|xml|javascript)$/.test(mime)
  )
    return 'text';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  return 'other';
}

export function AttachmentIcon({ file }: { file: Attachment }) {
  const kind = previewKind(file);
  const type = file.mimeType || '';
  const [Icon, color] =
    kind === 'pdf'
      ? [FileText, 'text-red-500']
      : kind === 'image'
        ? [Image, 'text-emerald-600']
        : kind === 'audio'
          ? [Music, 'text-amber-600']
          : kind === 'video'
            ? [Film, 'text-purple-500']
            : /excel|spreadsheet|csv/.test(type) || /\.(xlsx?|csv)$/i.test(file.filename)
              ? [FileSpreadsheet, 'text-emerald-600']
              : /zip|compressed|archive/.test(type) || /\.(rar|zip|7z|tar|gz)$/i.test(file.filename)
                ? [FileArchive, 'text-orange-500']
                : /json|javascript|typescript/.test(type)
                  ? [FileCode, 'text-sky-600']
                  : kind === 'text' || /\.(docx?|pptx?)$/i.test(file.filename)
                    ? [FileText, 'text-blue-600']
                    : [File, 'text-ink-muted'];
  return <Icon size={17} className={`shrink-0 ${color}`} aria-hidden="true" />;
}

async function fileUrl(id: string, token?: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('附件标识无效');
  return token !== undefined
    ? getShareAttachmentUrl(token, id)
    : (await apiClient.getAttachmentDownloadUrl(id)).downloadUrl;
}

export async function downloadAttachment(file: Attachment, token?: string) {
  const link = document.createElement('a');
  link.href = await fileUrl(file.id, token);
  link.download = file.filename;
  link.rel = 'noopener noreferrer';
  link.click();
}

function PreviewBody({ file, shareToken }: Props) {
  const [preview, setPreview] = useState<{ text?: string; url?: string; error?: string }>({});
  const [downloadError, setDownloadError] = useState(false);
  const kind = previewKind(file);
  useEffect(() => {
    if (kind === 'other') return;
    const controller = new AbortController();
    const { signal } = controller;
    let objectUrl = '';
    async function load() {
      const url = await fileUrl(file.id, shareToken);
      if (signal.aborted) return;
      if (kind === 'image' || kind === 'audio' || kind === 'video') {
        setPreview({ url });
        return;
      }
      // Never render server-provided HTML. Decode text as plain text and only embed PDF bytes.
      const response = await fetch(url, {
        signal,
        ...(kind === 'text' ? { headers: { Range: 'bytes=0-524287' } } : {}),
      });
      if (!response.ok) throw new Error('读取失败');
      const maxWordSize = 12 * 1024 * 1024;
      if (kind === 'word' && Number(response.headers.get('content-length')) > maxWordSize) {
        setPreview({ error: 'Word 文件超过 12 MB，请下载后查看。' });
        return;
      }
      const blob = await response.blob();
      if (kind === 'word') {
        try {
          if (blob.size > maxWordSize) throw new Error();
          const { wordText } = await import('./wordPreview');
          const text = wordText(new Uint8Array(await blob.arrayBuffer()));
          if (!signal.aborted)
            setPreview({ text: 'Word (.docx) 纯文本预览（不含版式与图片，完整效果请下载查看）\n\n' + text });
        } catch (err) {
          const message =
            err instanceof Error && err.message
              ? err.message
              : '无法提取 .docx 正文，请下载后用本地应用打开。';
          if (!signal.aborted) setPreview({ error: message });
        }
        return;
      }
      if (kind === 'text') {
        const text = await blob.slice(0, 524288).text();
        const size = Number(response.headers.get('Content-Range')?.split('/')[1] || blob.size);
        if (!signal.aborted)
          setPreview({ text: text + (size > 524288 ? '\n… 仅预览前 512 KB，请下载完整文件。' : '') });
      } else {
        if ((await blob.slice(0, 5).text()) !== '%PDF-') throw new Error('无效 PDF');
        if (signal.aborted) return;
        objectUrl = URL.createObjectURL(blob.slice(0, blob.size, 'application/pdf'));
        setPreview({ url: objectUrl });
      }
    }
    void load().catch(() => {
      if (!signal.aborted) setPreview({ error: '无法读取附件，请检查文件是否存在或仍有访问权限。' });
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id, kind, shareToken]);
  const failed = () => setPreview({ error: '浏览器无法显示此文件，请下载后查看。' });
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2 sm:gap-3 sm:p-4">
        <AttachmentIcon file={file} />
        <DialogTitle title={file.filename} className="line-clamp-2 min-w-0 flex-1 break-all text-sm font-semibold">
          {file.filename}
        </DialogTitle>
        <button
          type="button"
          className="nt-focus flex min-h-11 shrink-0 items-center gap-1 text-sm text-accent"
          onClick={() => void downloadAttachment(file, shareToken).catch(() => setDownloadError(true))}
        >
          <Download size={16} />
          下载
        </button>
        <DialogClose aria-label="关闭附件预览" className="nt-focus grid size-11 shrink-0 place-items-center">
          <X size={18} />
        </DialogClose>
      </div>
      <DialogDescription className="sr-only">附件预览，支持下载原文件。</DialogDescription>
      {downloadError && (
        <p role="alert" className="p-3 text-sm text-status-danger">
          下载失败，请重新打开附件。
        </p>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-1 place-items-center overflow-auto bg-canvas text-sm [&>p]:py-10">
        {kind === 'other' || preview.error ? (
          <div className="flex max-w-md flex-col items-center gap-4 p-8 text-center">
            <AttachmentIcon file={file} />
            {kind === 'other' ? (
              <p className="text-ink-muted">该格式暂不支持在线预览，请下载后用本地应用打开。</p>
            ) : (
              <p role="alert" className="text-ink-muted">
                {preview.error}
              </p>
            )}
            <button
              type="button"
              className="nt-focus inline-flex min-h-10 items-center gap-2 rounded-md border border-line px-4 py-2 text-sm font-medium text-accent hover:underline"
              onClick={() => void downloadAttachment(file, shareToken).catch(() => setDownloadError(true))}
            >
              <Download size={16} aria-hidden="true" />
              下载原文件
            </button>
          </div>
        ) : preview.text !== undefined ? (
          <pre className="w-full min-w-0 self-start whitespace-pre-wrap [overflow-wrap:anywhere] p-4">
            {preview.text || '空文件'}
          </pre>
        ) : !preview.url ? (
          <p role="status">正在读取附件…</p>
        ) : kind === 'pdf' ? (
          <iframe className="h-full min-h-[65dvh] w-full max-sm:min-h-0" title={file.filename} src={preview.url} />
        ) : kind === 'image' ? (
          <img
            className="max-h-[70dvh] max-w-full object-contain"
            src={preview.url}
            alt={file.filename}
            onError={failed}
          />
        ) : kind === 'audio' ? (
          <audio controls src={preview.url} onError={failed} />
        ) : (
          <video controls className="max-h-[70dvh] max-w-full" src={preview.url} onError={failed} />
        )}
      </div>
    </>
  );
}

export function AttachmentPreview({ file, shareToken, disabled, className }: Props) {
  const label = (
    <>
      <AttachmentIcon file={file} />
      <span className="min-w-0 truncate">{file.filename}</span>
    </>
  );
  const style =
    'nt-focus inline-flex min-w-0 max-w-full items-center gap-2 rounded-md text-left text-[13px] font-medium ' +
    (className || '');
  if (disabled) return <span className={style}>{label}</span>;
  return (
    <Dialog>
      <DialogTrigger
        type="button"
        aria-label={'查看 ' + file.filename}
        title={file.filename}
        className={style + ' hover:text-accent hover:underline'}
      >
        {label}
      </DialogTrigger>
      <DialogContent className="flex max-sm:h-dvh max-sm:w-full max-sm:rounded-none sm:max-h-[90dvh] max-w-4xl flex-col overflow-hidden">
        <PreviewBody file={file} shareToken={shareToken} />
      </DialogContent>
    </Dialog>
  );
}
