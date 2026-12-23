import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AttachmentPreview, previewKind } from '../src/components/Files/AttachmentPreview';
import { shareableOrigin } from '../src/config/shareOrigin';

describe('attachment previews', () => {
  const file = { id: 'test', filename: '资料.PDF', mimeType: 'application/octet-stream' };
  it('selects previews and falls back to downloading archives', () => {
    expect(previewKind(file)).toBe('pdf');
    expect(previewKind({ ...file, filename: '资料.docx' })).toBe('word');
    expect(previewKind({ ...file, mimeType: 'text/plain', filename: 'a.txt' })).toBe('text');
    expect(previewKind({ ...file, filename: '资料.zip' })).toBe('other');
  });
  it('keeps an icon but no interactive control when guest exports are disabled', () => {
    const html = renderToStaticMarkup(<AttachmentPreview file={file} disabled />);
    expect(html).toContain('<svg');
    expect(html).toContain(file.filename);
    expect(html).not.toContain('<button');
    expect(renderToStaticMarkup(<AttachmentPreview file={file} />)).toContain('查看 资料.PDF');
  });
});

describe('share origins', () => {
  it.each([
    'http://localhost:5174',
    'http://127.1',
    'http://[::1]',
    'http://0.0.0.0',
    'http://[::ffff:127.0.0.1]',
    'file:///',
    'https://user@host',
    'https://host/path',
  ])('rejects %s', (url) => expect(shareableOrigin(url)).toBe(''));
  it.each(['https://notes.example.org', 'http://192.168.1.5:5174', 'https://[2001:db8::1]'])(
    'accepts %s',
    (url) => expect(shareableOrigin(url + '/')).toBe(url),
  );
});
