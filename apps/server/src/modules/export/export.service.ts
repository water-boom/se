import {
  BadRequestException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DocPermission } from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { BusinessException } from '../../common/exceptions/business.exception';

export interface ExportResult {
  buffer: Buffer;
  contentType: string;
  filename: string;
}

@Injectable()
export class ExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  /**
   * API-61: GET /api/v1/documents/:docId/export?format=markdown|html|pdf|docx
   * 多格式纯本地离线导出引擎
   */
  async exportDocument(
    docId: string,
    format = 'markdown',
    user?: any,
  ): Promise<ExportResult> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });

    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const userId = user?.id || user?.userId;
    const sharePayload = user?.sharePayload;

    // 1. 校验文档有效权限 (至少具备 READ 权限)
    const perm = await this.permissionGuard.resolveEffectivePermission(
      doc,
      userId ? { userId } : undefined,
      sharePayload,
    );

    if (perm === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    // 2. 受控外链防导出铁律：若携带受控外链凭据且配置 allowExport === false，强制 403 阻断
    if (user?.isShareGuest || sharePayload) {
      if (sharePayload && sharePayload.allowExport === false) {
        throw new BusinessException(
          '该受控外链已被分享人禁止本地离线导出',
          HttpStatus.FORBIDDEN,
          HttpStatus.FORBIDDEN,
        );
      }
      if (sharePayload?.shareToken) {
        const share = await this.prisma.documentShare.findUnique({
          where: { shareToken: sharePayload.shareToken },
        });
        if (share && !share.allowExport) {
          throw new BusinessException(
            '该受控外链已被分享人禁止本地离线导出',
            HttpStatus.FORBIDDEN,
            HttpStatus.FORBIDDEN,
          );
        }
      }
    }

    const fmt = (format || 'markdown').toLowerCase();
    const safeTitle = (doc.title || 'untitled').replace(/[/\\?%*:|"<>]/g, '_');

    switch (fmt) {
      case 'markdown':
      case 'md': {
        const filename = `${safeTitle}.md`;
        const content = doc.contentMd || (doc.title ? `# ${doc.title}\n\n` : '');
        return {
          buffer: Buffer.from(content, 'utf-8'),
          contentType: 'text/markdown; charset=utf-8',
          filename,
        };
      }

      case 'html': {
        const filename = `${safeTitle}.html`;
        const htmlBuffer = this.renderHtml(doc.title, doc.contentMd || '');
        return {
          buffer: htmlBuffer,
          contentType: 'text/html; charset=utf-8',
          filename,
        };
      }

      case 'pdf': {
        const filename = `${safeTitle}.pdf`;
        const pdfBuffer = this.renderPdf(doc.title, doc.contentMd || '');
        return {
          buffer: pdfBuffer,
          contentType: 'application/pdf',
          filename,
        };
      }

      case 'docx': {
        const filename = `${safeTitle}.docx`;
        const docxBuffer = this.renderDocx(doc.title, doc.contentMd || '');
        return {
          buffer: docxBuffer,
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          filename,
        };
      }

      default:
        throw new BadRequestException(
          `不支持的导出格式: ${format}，支持 markdown|html|pdf|docx`,
        );
    }
  }

  /**
   * HTML 导出：导出排版完备、内嵌极简自包含样式的完整 HTML 页面
   */
  private renderHtml(title: string, markdown: string): Buffer {
    const escapeHtml = (str: string) =>
      str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const codeBlocks: string[] = [];
    const processed = markdown.replace(
      /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g,
      (_, lang, code) => {
        const idx = codeBlocks.length;
        codeBlocks.push(
          `<pre><code class="language-${escapeHtml(lang)}">${escapeHtml(code.trimEnd())}</code></pre>`,
        );
        return `__CODE_BLOCK_${idx}__`;
      },
    );

    const callouts: string[] = [];
    const processedWithCallouts = processed.replace(
      /(?:^|\n)>\s*\[!(INFO|SUCCESS|WARNING|DANGER|NOTE|TIP|IMPORTANT|CAUTION)\](?:\s+([^\n]+))?\r?\n((?:>[^\n]*(?:\r?\n|$))*)/gi,
      (_, typeMatch, customIcon, bodyLines) => {
        const rawType = typeMatch.toLowerCase();
        let type = 'info';
        if (['success', 'tip'].includes(rawType)) type = 'success';
        else if (['warning', 'caution', 'important'].includes(rawType)) type = 'warning';
        else if (['danger'].includes(rawType)) type = 'danger';
        else type = 'info';

        const defaultIcons: Record<string, string> = {
          info: '💡',
          success: '✅',
          warning: '⚠️',
          danger: '🚨',
        };

        const icon = (customIcon || '').trim() || defaultIcons[type] || '💡';
        const cleanedLines = (bodyLines || '')
          .split(/\r?\n/)
          .map((l: string) => l.replace(/^>\s?/, ''))
          .filter((l: string) => l.trim().length > 0);

        const contentHtml = cleanedLines.length > 0
          ? cleanedLines.map((l: string) => `<p>${inlineFormat(l)}</p>`).join('')
          : '<p></p>';

        const idx = callouts.length;
        callouts.push(
          `<div class="callout callout-${type}" data-type="callout" data-callout-type="${type}"><div class="callout-icon">${escapeHtml(icon)}</div><div class="callout-content">${contentHtml}</div></div>`
        );
        return `\n__CALLOUT_${idx}__\n`;
      },
    );

    const lines = processedWithCallouts.split(/\r?\n/);
    const htmlLines: string[] = [];
    let inList = false;
    let inOrderedList = false;

    const inlineFormat = (text: string): string => {
      return text
        .replace(/`([^`]+)`/g, (_, code) => `<code>${escapeHtml(code)}</code>`)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>')
        .replace(
          /!\[([^\]]*)\]\(([^)]+)\)/g,
          '<img src="$2" alt="$1" style="max-width: 100%; height: auto; border-radius: 8px; margin: 16px 0; border: 1px solid rgba(55,53,47,0.1);" />',
        )
        .replace(
          /\[([^\]]+)\]\(([^)]+)\)/g,
          '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
        );
    };

    for (const line of lines) {
      const trimmed = line.trim();

      if (!trimmed) {
        if (inList) {
          htmlLines.push('</ul>');
          inList = false;
        }
        if (inOrderedList) {
          htmlLines.push('</ol>');
          inOrderedList = false;
        }
        continue;
      }

      if (trimmed.startsWith('__CODE_BLOCK_') || trimmed.startsWith('__CALLOUT_')) {
        if (inList) {
          htmlLines.push('</ul>');
          inList = false;
        }
        if (inOrderedList) {
          htmlLines.push('</ol>');
          inOrderedList = false;
        }
        htmlLines.push(trimmed);
        continue;
      }

      const hMatch = line.match(/^(#{1,6})\s+(.*)$/);
      if (hMatch) {
        if (inList) {
          htmlLines.push('</ul>');
          inList = false;
        }
        if (inOrderedList) {
          htmlLines.push('</ol>');
          inOrderedList = false;
        }
        const lvl = hMatch[1].length;
        htmlLines.push(`<h${lvl}>${inlineFormat(hMatch[2])}</h${lvl}>`);
        continue;
      }

      if (trimmed.startsWith('> ')) {
        if (inList) {
          htmlLines.push('</ul>');
          inList = false;
        }
        if (inOrderedList) {
          htmlLines.push('</ol>');
          inOrderedList = false;
        }
        htmlLines.push(
          `<blockquote><p>${inlineFormat(trimmed.slice(2))}</p></blockquote>`,
        );
        continue;
      }

      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        if (inOrderedList) {
          htmlLines.push('</ol>');
          inOrderedList = false;
        }
        if (!inList) {
          htmlLines.push('<ul>');
          inList = true;
        }
        htmlLines.push(`<li>${inlineFormat(trimmed.slice(2))}</li>`);
        continue;
      }

      const olMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
      if (olMatch) {
        if (inList) {
          htmlLines.push('</ul>');
          inList = false;
        }
        if (!inOrderedList) {
          htmlLines.push('<ol>');
          inOrderedList = true;
        }
        htmlLines.push(`<li>${inlineFormat(olMatch[2])}</li>`);
        continue;
      }

      if (/^(\*\*\*|---|___)$/.test(trimmed)) {
        if (inList) {
          htmlLines.push('</ul>');
          inList = false;
        }
        if (inOrderedList) {
          htmlLines.push('</ol>');
          inOrderedList = false;
        }
        htmlLines.push('<hr />');
        continue;
      }

      if (inList) {
        htmlLines.push('</ul>');
        inList = false;
      }
      if (inOrderedList) {
        htmlLines.push('</ol>');
        inOrderedList = false;
      }
      htmlLines.push(`<p>${inlineFormat(trimmed)}</p>`);
    }

    if (inList) htmlLines.push('</ul>');
    if (inOrderedList) htmlLines.push('</ol>');

    let bodyHtml = htmlLines.join('\n');
    bodyHtml = bodyHtml.replace(
      /__CODE_BLOCK_(\d+)__/g,
      (_, idx) => codeBlocks[Number(idx)],
    );
    bodyHtml = bodyHtml.replace(
      /__CALLOUT_(\d+)__/g,
      (_, idx) => callouts[Number(idx)],
    );

    const fullHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      line-height: 1.6;
      color: #24292e;
      background-color: #ffffff;
      max-width: 860px;
      margin: 0 auto;
      padding: 40px 24px;
    }
    h1, h2, h3, h4, h5, h6 { margin-top: 24px; margin-bottom: 16px; font-weight: 600; line-height: 1.25; color: #1f2328; }
    h1 { font-size: 2em; padding-bottom: 0.3em; border-bottom: 1px solid #d0d7de; }
    h2 { font-size: 1.5em; padding-bottom: 0.3em; border-bottom: 1px solid #d0d7de; }
    p { margin-top: 0; margin-bottom: 16px; }
    blockquote { margin: 0 0 16px; padding: 0 1em; color: #57606a; border-left: 0.25em solid #d0d7de; }
    ul, ol { padding-left: 2em; margin-top: 0; margin-bottom: 16px; }
    li + li { margin-top: 0.25em; }
    pre { padding: 16px; overflow: auto; font-size: 85%; line-height: 1.45; background-color: #f6f8fa; border-radius: 6px; }
    code { font-family: ui-monospace, SFMono-Regular, SF Mono, Menlo, Consolas, Liberation Mono, monospace; font-size: 85%; background-color: rgba(175, 184, 193, 0.2); padding: 0.2em 0.4em; border-radius: 6px; }
    pre code { background: transparent; padding: 0; }
    hr { height: 0.25em; padding: 0; margin: 24px 0; background-color: #d0d7de; border: 0; }
    a { color: #0969da; text-decoration: none; }
    a:hover { text-decoration: underline; }
    /* Callout container styles */
    .callout { display: flex; align-items: flex-start; gap: 12px; margin: 16px 0; padding: 12px 16px; border-radius: 8px; border-width: 1px; border-style: solid; }
    .callout .callout-icon { font-size: 1.25rem; line-height: 1.4; flex-shrink: 0; width: 24px; height: 24px; }
    .callout .callout-content { flex: 1; min-width: 0; }
    .callout .callout-content p { margin: 4px 0; }
    .callout-info { background-color: #f0f7ff; border-color: #bae0ff; color: #1d39c4; }
    .callout-success { background-color: #f6ffed; border-color: #b7eb8f; color: #135200; }
    .callout-warning { background-color: #fffbe6; border-color: #ffe58f; color: #873800; }
    .callout-danger { background-color: #fff1f0; border-color: #ffa39e; color: #820014; }
  </style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <div class="content">
    ${bodyHtml}
  </div>
</body>
</html>`;

    return Buffer.from(fullHtml, 'utf-8');
  }

  /**
   * PDF 导出：纯本地生成符合 PDF-1.4 规范的标准二进制流
   */
  private renderPdf(title: string, markdown: string): Buffer {
    const sanitizeText = (str: string) =>
      str.replace(/[\\()]/g, '\\$&').replace(/[\r\n]+/g, ' ');

    const titleText = sanitizeText(title || 'Document');

    // 将正文拆解为适当长度的行并换行排版
    const lines: string[] = [];
    const rawLines = markdown.split(/\r?\n/);
    for (const r of rawLines) {
      const trimmed = r.trim();
      if (!trimmed) {
        lines.push('');
        continue;
      }
      for (let i = 0; i < trimmed.length; i += 75) {
        lines.push(trimmed.slice(i, i + 75));
      }
    }

    let textCommands = `BT\n/F1 18 Tf\n50 780 Td\n(${titleText}) Tj\n/F1 11 Tf\n16 TL\n0 -28 Td\n`;
    for (const line of lines.slice(0, 42)) {
      if (line === '') {
        textCommands += `T*\n`;
      } else {
        textCommands += `(${sanitizeText(line)}) '\n`;
      }
    }
    textCommands += `ET`;

    const streamLength = Buffer.byteLength(textCommands, 'utf-8');

    const obj1 = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
    const obj2 = '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n';
    const obj3 =
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n';
    const obj4 =
      '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n';
    const obj5 = `5 0 obj\n<< /Length ${streamLength} >>\nstream\n${textCommands}\nendstream\nendobj\n`;

    const header = '%PDF-1.4\n';
    const offset1 = Buffer.byteLength(header, 'utf-8');
    const offset2 = offset1 + Buffer.byteLength(obj1, 'utf-8');
    const offset3 = offset2 + Buffer.byteLength(obj2, 'utf-8');
    const offset4 = offset3 + Buffer.byteLength(obj3, 'utf-8');
    const offset5 = offset4 + Buffer.byteLength(obj4, 'utf-8');
    const xrefOffset = offset5 + Buffer.byteLength(obj5, 'utf-8');

    const pad = (n: number) => String(n).padStart(10, '0');

    const xref = `xref\n0 6\n0000000000 65535 f \n${pad(offset1)} 00000 n \n${pad(offset2)} 00000 n \n${pad(offset3)} 00000 n \n${pad(offset4)} 00000 n \n${pad(offset5)} 00000 n \n`;
    const trailer = `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    return Buffer.from(
      header + obj1 + obj2 + obj3 + obj4 + obj5 + xref + trailer,
      'utf-8',
    );
  }

  /**
   * DOCX 导出：纯本地生成符合 OpenXML 标准的 .docx 格式二进制流
   */
  private renderDocx(title: string, markdown: string): Buffer {
    const escapeXml = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

    const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

    const rawParagraphs = markdown.split(/\r?\n/);
    const paragraphsXml = rawParagraphs
      .map((line) => {
        const trimmed = line.trim();
        const hMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
        if (hMatch) {
          const lvl = hMatch[1].length;
          const sz = Math.max(22, 36 - lvl * 4);
          return `<w:p><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${escapeXml(hMatch[2])}</w:t></w:r></w:p>`;
        }
        return `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`;
      })
      .join('');

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:spacing w:after="280"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="40"/></w:rPr><w:t xml:space="preserve">${escapeXml(title)}</w:t></w:r></w:p>
    ${paragraphsXml}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`;

    return this.createZip([
      { name: '[Content_Types].xml', content: Buffer.from(contentTypesXml, 'utf-8') },
      { name: '_rels/.rels', content: Buffer.from(relsXml, 'utf-8') },
      { name: 'word/document.xml', content: Buffer.from(documentXml, 'utf-8') },
    ]);
  }

  private crc32(buf: Buffer): number {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc ^= buf[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  private createZip(files: Array<{ name: string; content: Buffer }>): Buffer {
    const localHeaders: Buffer[] = [];
    const centralHeaders: Buffer[] = [];
    let offset = 0;

    for (const file of files) {
      const nameBuf = Buffer.from(file.name, 'utf-8');
      const crc = this.crc32(file.content);
      const size = file.content.length;

      const localHeader = Buffer.alloc(30 + nameBuf.length);
      localHeader.writeUInt32LE(0x04034b50, 0);
      localHeader.writeUInt16LE(20, 4);
      localHeader.writeUInt16LE(0, 6);
      localHeader.writeUInt16LE(0, 8);
      localHeader.writeUInt16LE(0, 10);
      localHeader.writeUInt16LE(0, 12);
      localHeader.writeUInt32LE(crc, 14);
      localHeader.writeUInt32LE(size, 18);
      localHeader.writeUInt32LE(size, 22);
      localHeader.writeUInt16LE(nameBuf.length, 26);
      localHeader.writeUInt16LE(0, 28);
      nameBuf.copy(localHeader, 30);

      localHeaders.push(localHeader, file.content);

      const centralHeader = Buffer.alloc(46 + nameBuf.length);
      centralHeader.writeUInt32LE(0x02014b50, 0);
      centralHeader.writeUInt16LE(20, 4);
      centralHeader.writeUInt16LE(20, 6);
      centralHeader.writeUInt16LE(0, 8);
      centralHeader.writeUInt16LE(0, 10);
      centralHeader.writeUInt16LE(0, 12);
      centralHeader.writeUInt16LE(0, 14);
      centralHeader.writeUInt32LE(crc, 16);
      centralHeader.writeUInt32LE(size, 20);
      centralHeader.writeUInt32LE(size, 24);
      centralHeader.writeUInt16LE(nameBuf.length, 28);
      centralHeader.writeUInt16LE(0, 30);
      centralHeader.writeUInt16LE(0, 32);
      centralHeader.writeUInt16LE(0, 34);
      centralHeader.writeUInt16LE(0, 36);
      centralHeader.writeUInt32LE(0, 38);
      centralHeader.writeUInt32LE(offset, 42);
      nameBuf.copy(centralHeader, 46);

      centralHeaders.push(centralHeader);
      offset += localHeader.length + size;
    }

    const centralDirSize = centralHeaders.reduce((acc, h) => acc + h.length, 0);

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(centralDirSize, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...localHeaders, ...centralHeaders, eocd]);
  }
}
