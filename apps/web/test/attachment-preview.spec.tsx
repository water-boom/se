import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AttachmentPreview, previewKind } from '../src/components/Files/AttachmentPreview';
import { extractDocxXmlText, wordText } from '../src/components/Files/wordPreview';
import { shareableOrigin } from '../src/config/shareOrigin';

type MockElement = { localName: string; textContent?: string; children?: MockElement[] };
const el = (localName: string, children: MockElement[] = [], textContent = ''): MockElement => ({
  localName,
  children,
  textContent,
});

describe('attachment previews', () => {
  const file = { id: 'test', filename: '资料.PDF', mimeType: 'application/octet-stream' };
  it('selects previews and falls back to downloading archives', () => {
    expect(previewKind(file)).toBe('pdf');
    expect(previewKind({ ...file, filename: '资料.docx' })).toBe('word');
    expect(previewKind({ ...file, mimeType: 'text/plain', filename: 'a.txt' })).toBe('text');
    expect(previewKind({ ...file, filename: '资料.zip' })).toBe('other');
  });
  it('marks legacy .doc, ppt/pptx, and xls/xlsx as unsupported for inline preview', () => {
    expect(previewKind({ ...file, filename: '旧版.doc', mimeType: 'application/msword' })).toBe('other');
    expect(previewKind({ ...file, filename: '旧版.doc', mimeType: 'application/octet-stream' })).toBe('other');
    expect(
      previewKind({
        ...file,
        filename: '误标.doc',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    ).toBe('other');
    expect(previewKind({ ...file, filename: '演示.ppt', mimeType: 'application/vnd.ms-powerpoint' })).toBe(
      'other',
    );
    expect(
      previewKind({
        ...file,
        filename: '演示.pptx',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      }),
    ).toBe('other');
    expect(previewKind({ ...file, filename: '表格.xls', mimeType: 'application/vnd.ms-excel' })).toBe(
      'other',
    );
    expect(
      previewKind({
        ...file,
        filename: '表格.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    ).toBe('other');
  });
  it('rejects legacy CFB .doc and non-ZIP payloads in wordText', () => {
    const cfbHeader = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(() => wordText(cfbHeader)).toThrow('仅支持标准 .docx 格式预览');
    expect(() => wordText(new Uint8Array([0x01, 0x02, 0x03, 0x04]))).toThrow('仅支持标准 .docx 格式预览');
  });
  it('extracts structured docx text while filtering field instructions and deleted runs', () => {
    const doc = el('document', [
      el('body', [
        el('p', [
          el('r', [el('t', [], '标题')]),
          el('r', [el('instrText', [], 'TOC \\o "1-3"')]),
          el('r', [el('delText', [], '已删除')]),
          el('del', [el('r', [el('t', [], '修订块')])]),
          el('r', [el('tab'), el('t', [], '副标')]),
          el('r', [el('br'), el('t', [], '第二行')]),
        ]),
        el('tbl', [
          el('tr', [
            el('tc', [el('p', [el('r', [el('t', [], '列一')])])]),
            el('tc', [el('p', [el('r', [el('t', [], '列二')])])]),
          ]),
        ]),
        el('p', [el('r', [el('t', [], '尾段')])]),
      ]),
    ]);
    expect(extractDocxXmlText(doc as unknown as Element)).toBe('标题\t副标\n第二行\n列一\t列二\n尾段');
  });
  it('throws when extracted docx text contains too many replacement characters', () => {
    const noisy = el('document', [
      el('body', [el('p', [el('r', [el('t', [], '正常内容' + '\uFFFD'.repeat(5) + '结尾')])])]),
    ]);
    expect(() => extractDocxXmlText(noisy as unknown as Element)).toThrow('无法解码为可读正文');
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
