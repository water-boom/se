import { apiClient } from './apiClient';

export type ExportFormat = 'markdown' | 'html' | 'pdf' | 'docx';

export async function downloadDocument(docId: string, title: string, format: ExportFormat): Promise<void> {
  const blob = await apiClient.exportDoc(docId, format);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${title || 'SyncNote文稿'}.${format === 'markdown' ? 'md' : format}`;
  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}
