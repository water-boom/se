import { astToMarkdown } from "@syncnote/shared";
import {
  BadRequestException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DocPermission } from "@syncnote/shared";
import PDFDocument = require("pdfkit");
import MarkdownIt = require("markdown-it");
import {
  Document as WordDocument,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
} from "docx";
import * as fs from "fs/promises";
import * as path from "path";
import { PrismaService } from "../../prisma/prisma.service";
import { DocumentPermissionGuard } from "../../guards/document-permission.guard";
import { BusinessException } from "../../common/exceptions/business.exception";
import { resolveLiveShareContext } from "../../common";

const CJK_FONT_PATH = path.resolve(
  __dirname,
  "../../../assets/fonts/NotoSansCJKsc-Regular.otf",
);
let cachedCjkFontPromise: Promise<Buffer> | null = null;

function getCachedCjkFontBuffer(): Promise<Buffer> {
  if (!cachedCjkFontPromise) {
    cachedCjkFontPromise = fs.readFile(CJK_FONT_PATH).catch((err) => {
      cachedCjkFontPromise = null;
      throw err;
    });
  }
  return cachedCjkFontPromise;
}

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
    format = "markdown",
    user?: any,
  ): Promise<ExportResult> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });

    if (!doc || doc.isDeleted) {
      throw new NotFoundException("文档记录不存在或已被删除");
    }

    const userId = user?.id || user?.userId;
    const sharePayload = user?.sharePayload;
    const liveShare = sharePayload
      ? await resolveLiveShareContext(this.prisma, sharePayload)
      : undefined;
    if (sharePayload && !liveShare) {
      throw new NotFoundException("文档记录不存在或已被删除");
    }

    // 1. 校验文档有效权限 (至少具备 READ 权限)
    const perm = await this.permissionGuard.resolveEffectivePermission(
      doc,
      userId ? { userId } : undefined,
      liveShare?.shareContext,
    );

    if (perm === DocPermission.NONE) {
      throw new NotFoundException("文档记录不存在或已被删除");
    }

    // 2. 受控外链防导出铁律：若携带受控外链凭据且配置 allowExport === false，强制 403 阻断
    if (user?.isShareGuest || sharePayload) {
      if (
        sharePayload?.allowExport === false ||
        liveShare?.shareContext?.allowExport === false ||
        (liveShare?.shareRecord && !liveShare.shareRecord.allowExport)
      ) {
        throw new BusinessException(
          "该受控外链已被分享人禁止本地离线导出",
          HttpStatus.FORBIDDEN,
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const fmt = (format || "markdown").toLowerCase();
    const safeTitle = (doc.title || "untitled").replace(/[/\\?%*:|"<>]/g, "_");

    const markdown = doc.contentMd || astToMarkdown(doc.contentAst);
    switch (fmt) {
      case "markdown":
      case "md": {
        const filename = `${safeTitle}.md`;
        const content =
          markdown || (doc.title ? `# ${doc.title}\n\n` : "");
        return {
          buffer: Buffer.from(content, "utf-8"),
          contentType: "text/markdown; charset=utf-8",
          filename,
        };
      }

      case "html": {
        const filename = `${safeTitle}.html`;
        const htmlBuffer = this.renderHtml(doc.title, markdown);
        return {
          buffer: htmlBuffer,
          contentType: "text/html; charset=utf-8",
          filename,
        };
      }

      case "pdf": {
        const filename = `${safeTitle}.pdf`;
        const pdfBuffer = await this.renderPdf(doc.title, markdown);
        return {
          buffer: pdfBuffer,
          contentType: "application/pdf",
          filename,
        };
      }

      case "docx": {
        const filename = `${safeTitle}.docx`;
        const docxBuffer = await this.renderDocx(
          doc.title,
          markdown,
        );
        return {
          buffer: docxBuffer,
          contentType:
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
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
    const renderer = new MarkdownIt({
      html: false,
      breaks: true,
      linkify: false,
    });
    const escape = (value: string) => renderer.utils.escapeHtml(value);
    const callouts: string[] = [];
    const source = markdown.replace(
      /(?:^|\n)>\s*\[!(INFO|SUCCESS|WARNING|DANGER|NOTE|TIP|IMPORTANT|CAUTION)\](?:[^\n]*)\r?\n((?:>[^\n]*(?:\r?\n|$))*)/gi,
      (_, kind: string, body: string) => {
        const content = body
          .split(/\r?\n/)
          .map((line) => line.replace(/^>\s?/, ""))
          .join("\n");
        const index = callouts.length;
        callouts.push(
          '<aside class="callout callout-' +
            kind.toLowerCase() +
            '">' +
            renderer.render(content) +
            "</aside>",
        );
        return "\n\nSYNCNOTECALLOUT" + index + "PLACEHOLDER\n\n";
      },
    );
    let body = renderer
      .render(source)
      .replace(
        /<p>SYNCNOTECALLOUT(\d+)PLACEHOLDER<\/p>/g,
        (_, index) => callouts[Number(index)],
      );
    body = body.replace(
      /<img ([^>]+)>/g,
      '<img $1 style="max-width:100%; border-radius: 8px">',
    );
    body = body
      .replace(/<li>\[x\]\s*/gi, '<li style="list-style:none"><input type="checkbox" checked disabled /> ')
      .replace(/<li>\[\s\]\s*/g, '<li style="list-style:none"><input type="checkbox" disabled /> ');
    return Buffer.from(
      '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>' +
        escape(title) +
        "</title><style>body{max-width:860px;margin:auto;padding:40px 24px;font-family: -apple-system, BlinkMacSystemFont, sans-serif;line-height:1.7}pre{white-space:pre-wrap;background:#f6f8fa;padding:16px}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:8px}.callout{border-left:4px solid #2383e2;padding:12px;background:#f0f7ff}img{max-width:100%}</style></head><body><h1>" +
        escape(title) +
        "</h1>" +
        body +
        "</body></html>",
      "utf8",
    );
  }

  private async renderPdf(title: string, markdown: string): Promise<Buffer> {
    const fontBuffer = await getCachedCjkFontBuffer();
    return new Promise((resolve, reject) => {
      const pdf = new PDFDocument({
        size: "A4",
        margin: 50,
        pdfVersion: "1.4",
        info: { Title: title },
      });
      const chunks: Buffer[] = [];
      pdf.on("data", (chunk) => chunks.push(chunk));
      pdf.on("end", () => resolve(Buffer.concat(chunks)));
      pdf.on("error", reject);
      try {
        pdf.font(fontBuffer);
        pdf.fontSize(18).text(title).moveDown();
        // PDFKit wraps and paginates the complete document and embeds the local CJK font.
        for (const line of markdown.split(/\r?\n/)) {
          const heading = line.match(/^(#{1,6})\s+(.*)$/);
          pdf
            .fontSize(heading ? Math.max(12, 20 - heading[1].length * 2) : 11)
            .text(heading ? heading[2] : line || " ", { lineGap: 4 });
        }
        pdf.end();
      } catch (error) {
        reject(error);
      }
    });
  }

  private async renderDocx(title: string, markdown: string): Promise<Buffer> {
    const inline = (text: string) =>
      text
        .split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/)
        .filter(Boolean)
        .map((part) => {
          if (part.startsWith("**"))
            return new TextRun({ text: part.slice(2, -2), bold: true });
          if (part.startsWith("*"))
            return new TextRun({ text: part.slice(1, -1), italics: true });
          if (part.startsWith("`"))
            return new TextRun({ text: part.slice(1, -1), font: "Consolas" });
          return new TextRun(part);
        });
    let code = false;
    const paragraphs = markdown.split(/\r?\n/).map((line) => {
      if (line.startsWith("```")) {
        code = !code;
        return new Paragraph("");
      }
      if (code)
        return new Paragraph({
          children: [new TextRun({ text: line, font: "Consolas" })],
        });
      const h = line.match(/^(#{1,6})\s+(.*)$/);
      if (h)
        return new Paragraph({
          heading: ("Heading" + h[1].length) as typeof HeadingLevel.HEADING_1,
          children: inline(h[2]),
        });
      const bullet = line.match(/^[-*]\s+(.*)$/);
      return new Paragraph({
        children: inline(bullet ? bullet[1] : line),
        ...(bullet ? { bullet: { level: 0 } } : {}),
      });
    });
    return Packer.toBuffer(
      new WordDocument({
        sections: [
          {
            children: [
              new Paragraph({ text: title, heading: HeadingLevel.TITLE }),
              ...paragraphs,
            ],
          },
        ],
      }),
    );
  }
}
