import * as CFB from 'cfb';
import { unzipSync } from 'fflate';

const maxChars = 500000;

// Word 97–2003 stores the current text as a list of pieces in the CLX.
// Read only the main story, avoiding unrelated streams and superseded text.
function legacyText(bytes: Uint8Array) {
  const archive = CFB.read(bytes, { type: 'array' });
  function stream(name: string) {
    const content = CFB.find(archive, name)?.content;
    if (!content) throw new Error('缺少 Word 数据流');
    const data = new Uint8Array(content);
    return new DataView(data.buffer);
  }
  const word = stream('WordDocument');
  const flags = word.getUint16(10, true);
  if (word.getUint16(0, true) !== 0xa5ec || flags & 0x8100) throw new Error('不支持此 Word 格式');
  const end = Math.min(maxChars + 1, word.getUint32(0x4c, true));
  const table = stream(flags & 512 ? '1Table' : '0Table');
  let pos = word.getUint32(0x1a2, true);
  const limit = pos + word.getUint32(0x1a6, true);
  while (pos < limit && table.getUint8(pos) === 1) pos += 3 + table.getUint16(pos + 1, true);
  const length = table.getUint32(pos + 1, true);
  const count = (length - 4) / 12;
  if (
    table.getUint8(pos) !== 2 ||
    pos + 5 + length > limit ||
    limit > table.byteLength ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 100000
  )
    throw new Error('无效的 Word 文本索引');
  const cp = pos + 5;
  const pieces = cp + (count + 1) * 4;
  const single = new TextDecoder('windows-1252');
  const wide = new TextDecoder('utf-16le');
  let text = '';
  for (let i = 0; i < count; i++) {
    const start = table.getUint32(cp + i * 4, true);
    if (start >= end) break;
    const size = Math.min(end, table.getUint32(cp + (i + 1) * 4, true)) - start;
    const fc = table.getUint32(pieces + i * 8 + 2, true);
    const compressed = Boolean(fc & 0x40000000);
    const offset = compressed ? (fc & 0x3fffffff) / 2 : fc;
    if (size < 0 || text.length + size > maxChars + 1) throw new Error('无效的 Word 文本长度');
    text += (compressed ? single : wide).decode(
      new Uint8Array(word.buffer, offset, size * (compressed ? 1 : 2)),
    );
  }
  return text
    .replace(/\r/g, '\n')
    .replace(/\x07/g, '\t')
    .replace(/[\x00-\x08\x0b-\x1f]/g, '');
}

function docxText(bytes: Uint8Array) {
  const path = 'word/document.xml';
  const xml = unzipSync(bytes, { filter: (f) => f.name === path && f.originalSize <= 12 * 1024 * 1024 })[
    path
  ];
  if (!xml) throw new Error('无法读取 Word 正文');
  const source = new TextDecoder().decode(xml);
  if (source.includes('<!DOCTYPE')) throw new Error('不支持此 XML');
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('无效的 XML');
  let text = '';
  let previous: Element | null = null;
  for (const node of Array.from(doc.getElementsByTagNameNS('*', 't'))) {
    const paragraph = node.closest('p');
    if (paragraph !== previous) text += '\n';
    previous = paragraph;
    text += node.textContent;
    if (text.length > maxChars) break;
  }
  return text.trim();
}

export function wordText(bytes: Uint8Array) {
  const text = bytes[0] === 0x50 && bytes[1] === 0x4b ? docxText(bytes) : legacyText(bytes);
  if (!text.trim()) throw new Error('未找到可预览的正文');
  return text.length > maxChars ? text.slice(0, maxChars) + '\n… 请下载查看完整文件。' : text;
}
