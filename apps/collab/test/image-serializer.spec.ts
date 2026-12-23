import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import {
  astToMarkdown,
  proseMirrorAstToYDoc,
  yDocToProseMirrorAstAndMd,
} from '../src/serializer.js';

describe('Task-32: Image AST & Markdown Serialization in Collab Service', () => {
  it('converts an image AST node into standard Markdown image syntax', () => {
    const imageNode = {
      type: 'image',
      attrs: {
        src: 'https://minio.local/syncnote-assets/arch.png',
        alt: '架构时序图',
        title: '图 1-1',
      },
    };

    const md = astToMarkdown(imageNode);
    expect(md).toBe('![架构时序图](https://minio.local/syncnote-assets/arch.png "图 1-1")');
  });

  it('converts an image AST node without title into concise Markdown image syntax', () => {
    const imageNode = {
      type: 'image',
      attrs: {
        src: 'https://minio.local/syncnote-assets/flow.png',
        alt: '流程图',
      },
    };

    const md = astToMarkdown(imageNode);
    expect(md).toBe('![流程图](https://minio.local/syncnote-assets/flow.png)');
  });

  it('serializes Y.Doc with an image XmlElement into ProseMirror AST and Markdown', () => {
    const ydoc = new Y.Doc();
    const fragment = ydoc.getXmlFragment('default');

    const p = new Y.XmlElement('paragraph');
    const t = new Y.XmlText('系统架构如下：');
    p.insert(0, [t]);

    const img = new Y.XmlElement('image');
    img.setAttribute('src', 'https://minio.local/syncnote-assets/system.png');
    img.setAttribute('alt', '系统架构图');

    fragment.insert(0, [p, img]);

    const { ast, md } = yDocToProseMirrorAstAndMd(ydoc);

    expect(ast.type).toBe('doc');
    expect(ast.content).toHaveLength(2);
    expect(ast.content[1].type).toBe('image');
    expect(ast.content[1].attrs.src).toBe('https://minio.local/syncnote-assets/system.png');
    expect(md).toContain('![系统架构图](https://minio.local/syncnote-assets/system.png)');
  });

  it('reconstructs Y.Doc from AST containing image node', () => {
    const ast = {
      type: 'doc',
      content: [
        {
          type: 'image',
          attrs: {
            src: 'https://minio.local/syncnote-assets/test.png',
            alt: '测试图',
          },
        },
      ],
    };

    const ydoc = proseMirrorAstToYDoc(ast);
    const fragment = ydoc.getXmlFragment('default');
    expect(fragment.length).toBe(1);

    const firstElement = fragment.get(0) as Y.XmlElement;
    expect(firstElement.nodeName).toBe('image');
    expect(firstElement.getAttribute('src')).toBe('https://minio.local/syncnote-assets/test.png');
    expect(firstElement.getAttribute('alt')).toBe('测试图');
  });
});

it('preserves a file block without persisting temporary download URLs', () => {
  const attrs = { attachmentId: 'file-1', filename: '讲义.pdf', mimeType: 'application/pdf' };
  const doc = proseMirrorAstToYDoc({ type: 'doc', content: [{ type: 'attachmentFile', attrs }] });
  const { ast, md } = yDocToProseMirrorAstAndMd(doc);
  expect(ast.content?.[0]).toMatchObject({ type: 'attachmentFile', attrs });
  expect(md).toContain('[讲义.pdf](attachment://file-1)');
  doc.destroy();
});
