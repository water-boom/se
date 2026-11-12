import { describe, it, expect } from 'vitest';
import { Editor, getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {
  CalloutExtension,
  CALLOUT_DEFAULT_ICONS,
  CALLOUT_STYLE_THEMES,
  CalloutType,
} from '../src/components/Editor/extensions/CalloutExtension';
import {
  CodeBlockExtension,
  lowlight,
} from '../src/components/Editor/extensions/CodeBlockExtension';
import { markdownToHtml } from '../src/components/Editor/CollabEditor';
import * as Y from 'yjs';
import {
  astToMarkdown,
  proseMirrorAstToYDoc,
  yDocToProseMirrorAstAndMd,
} from '../../collab/src/serializer';

describe('Task-34: Rich Blocks - Callout Container & Syntax-Highlighted CodeBlock', () => {
  describe('CalloutExtension Schema & Attributes', () => {
    const schema = getSchema([
      StarterKit.configure({ codeBlock: false }),
      CalloutExtension,
      CodeBlockExtension,
    ]);

    it('registers callout as a container block node with block+ content', () => {
      expect(schema.nodes.callout).toBeDefined();
      expect(schema.nodes.callout.spec.group).toBe('block');
      expect(schema.nodes.callout.spec.content).toBe('block+');
      expect(schema.nodes.callout.spec.defining).toBe(true);
    });

    it('defaults type to info and supports all 4 semantic styles', () => {
      const types: CalloutType[] = ['info', 'success', 'warning', 'danger'];

      types.forEach((type) => {
        const node = schema.nodes.callout.createAndFill({ type });
        expect(node).not.toBeNull();
        expect(node!.attrs.type).toBe(type);
        expect(CALLOUT_DEFAULT_ICONS[type]).toBeDefined();
        expect(CALLOUT_STYLE_THEMES[type]).toBeDefined();
      });
    });

    it('supports customizable icon emoji and overrides default icon', () => {
      const customEmoji = '⚡';
      const node = schema.nodes.callout.createAndFill({
        type: 'warning',
        icon: customEmoji,
      });

      expect(node).not.toBeNull();
      expect(node!.attrs.type).toBe('warning');
      expect(node!.attrs.icon).toBe(customEmoji);
    });

    it('renderHTML produces clean DOM structure with icon and content hole', () => {
      const node = schema.nodes.callout.create(
        { type: 'danger', icon: '🚨' },
        schema.nodes.paragraph.create({}, schema.text('System alert!')),
      );

      const renderSpec = CalloutExtension.config.renderHTML!.call(
        { options: { HTMLAttributes: {}, defaultType: 'info' } } as any,
        {
          node: node as any,
          HTMLAttributes: {},
        },
      ) as any;

      expect(renderSpec[0]).toBe('div');
      expect(renderSpec[1]['data-type']).toBe('callout');
      expect(renderSpec[1]['data-callout-type']).toBe('danger');
      expect(renderSpec[1]['data-callout-icon']).toBe('🚨');
      expect(renderSpec[1].class).toContain('syncnote-callout');
      expect(renderSpec[1].class).toContain('callout-danger');

      // First child is callout-icon
      const iconChild = renderSpec[2];
      expect(iconChild[0]).toBe('div');
      expect(iconChild[1].class).toBe('callout-icon');
      expect(iconChild[2]).toBe('🚨');

      // Second child is callout-content with hole 0
      const contentChild = renderSpec[3];
      expect(contentChild[0]).toBe('div');
      expect(contentChild[1].class).toBe('callout-content');
      expect(contentChild[2]).toBe(0);
    });
  });

  describe('Callout Commands & TipTap Editor Operations', () => {
    it('sets, toggles, and updates callout attributes in an active editor', () => {
      const editor = new Editor({
        extensions: [
          StarterKit.configure({ undoRedo: false, codeBlock: false }),
          CalloutExtension,
          CodeBlockExtension,
        ],
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: '重要通知：服务将于今晚进行升级维护。',
                },
              ],
            },
          ],
        },
      });

      expect(editor.isActive('callout')).toBe(false);

      // Select all content to wrap
      editor.commands.selectAll();

      // 1. Wrap into Callout with Info style
      editor.commands.setCallout({ type: 'info' });
      expect(editor.isActive('callout')).toBe(true);

      const json = editor.getJSON();
      const firstNode = json.content?.[0];
      expect(firstNode?.type).toBe('callout');
      expect(firstNode?.attrs?.type).toBe('info');

      // 2. Update to Warning style with custom icon
      editor.commands.updateCalloutAttrs({ type: 'warning', icon: '⚠️' });
      const updatedJson = editor.getJSON();
      const updatedNode = updatedJson.content?.[0];
      expect(updatedNode?.attrs?.type).toBe('warning');
      expect(updatedNode?.attrs?.icon).toBe('⚠️');

      // 3. Move cursor inside Callout content and toggle off (lifts to paragraph)
      editor.commands.setTextSelection(3);
      editor.commands.toggleCallout();
      expect(editor.isActive('callout')).toBe(false);

      editor.destroy();
    });
  });

  describe('CodeBlockLowlight Extension & Syntax Highlighting', () => {
    it('initializes lowlight with registered languages', () => {
      expect(lowlight).toBeDefined();
      const langs = lowlight.listLanguages();
      expect(langs.length).toBeGreaterThan(10);
      expect(langs).toContain('typescript');
      expect(langs).toContain('javascript');
      expect(langs).toContain('python');
    });

    it('creates syntax-highlighted code block node in editor without collision', () => {
      const editor = new Editor({
        extensions: [
          StarterKit.configure({ undoRedo: false, codeBlock: false }),
          CodeBlockExtension,
          CalloutExtension,
        ],
        content: {
          type: 'doc',
          content: [
            {
              type: 'codeBlock',
              attrs: { language: 'typescript' },
              content: [
                {
                  type: 'text',
                  text: 'const x: number = 42;',
                },
              ],
            },
          ],
        },
      });

      expect(editor.isActive('codeBlock')).toBe(true);
      const json = editor.getJSON();
      expect(json.content?.[0].type).toBe('codeBlock');
      expect(json.content?.[0].attrs?.language).toBe('typescript');

      // Toggle code block to paragraph and back
      editor.commands.selectAll();
      editor.commands.toggleCodeBlock();
      expect(editor.isActive('codeBlock')).toBe(false);

      editor.commands.toggleCodeBlock({ language: 'python' });
      expect(editor.isActive('codeBlock')).toBe(true);
      expect(editor.getJSON().content?.[0].attrs?.language).toBe('python');

      editor.destroy();
    });
  });

  describe('markdownToHtml Pipeline in CollabEditor', () => {
    it('translates code fence blocks into syntax-highlighted pre/code tags', () => {
      const md = '```typescript\nfunction add(a: number, b: number) {\n  return a + b;\n}\n```';
      const html = markdownToHtml(md);

      expect(html).toContain('<pre><code class="language-typescript">');
      expect(html).toContain('function add(a: number, b: number)');
      expect(html).toContain('return a + b;');
      expect(html).toContain('</code></pre>');
    });

    it('translates GFM Alert syntax into 4 semantic callout container styles', () => {
      const infoMd = '> [!INFO] 💡\n> 这是系统提示消息';
      const successMd = '> [!SUCCESS] ✅\n> 部署已成功上线';
      const warningMd = '> [!WARNING] ⚠️\n> 请注意数据库容量配额';
      const dangerMd = '> [!DANGER] 🚨\n> 核心服务出现异常报错';

      const infoHtml = markdownToHtml(infoMd);
      expect(infoHtml).toContain('callout-info');
      expect(infoHtml).toContain('💡');
      expect(infoHtml).toContain('这是系统提示消息');

      const successHtml = markdownToHtml(successMd);
      expect(successHtml).toContain('callout-success');
      expect(successHtml).toContain('✅');
      expect(successHtml).toContain('部署已成功上线');

      const warningHtml = markdownToHtml(warningMd);
      expect(warningHtml).toContain('callout-warning');
      expect(warningHtml).toContain('⚠️');
      expect(warningHtml).toContain('请注意数据库容量配额');

      const dangerHtml = markdownToHtml(dangerMd);
      expect(dangerHtml).toContain('callout-danger');
      expect(dangerHtml).toContain('🚨');
      expect(dangerHtml).toContain('核心服务出现异常报错');
    });

    it('correctly handles multi-line callouts and standard blockquotes', () => {
      const mixedMd =
        '> [!INFO] 💡\n> 第一行提示信息\n> 第二行提示信息\n\n> 这是一个普通引用块内容';
      const html = markdownToHtml(mixedMd);

      expect(html).toContain('callout-info');
      expect(html).toContain('第一行提示信息');
      expect(html).toContain('第二行提示信息');
      expect(html).toContain('<blockquote><p>这是一个普通引用块内容</p></blockquote>');
    });
  });

  describe('Collab Serializer AST & Y.Doc Round-trip for Rich Blocks', () => {
    it('serializes Callout and CodeBlock AST nodes to Markdown correctly', () => {
      const ast = {
        type: 'doc',
        content: [
          {
            type: 'callout',
            attrs: { type: 'success', icon: '🎉' },
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: '恭喜！Task-34 全部验收通过。' }],
              },
            ],
          },
          {
            type: 'codeBlock',
            attrs: { language: 'typescript' },
            content: [
              {
                type: 'text',
                text: 'const completed: boolean = true;',
              },
            ],
          },
        ],
      };

      const md = astToMarkdown(ast);
      expect(md).toContain('> [!SUCCESS] 🎉');
      expect(md).toContain('> 恭喜！Task-34 全部验收通过。');
      expect(md).toContain('```typescript\nconst completed: boolean = true;\n```');
    });

    it('performs complete Y.Doc and ProseMirror AST round-trip with Callout and CodeBlock', () => {
      const originalAst = {
        type: 'doc',
        content: [
          {
            type: 'callout',
            attrs: { type: 'danger', icon: '🚨' },
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: '危险：严禁直接操作生产库' }],
              },
            ],
          },
          {
            type: 'codeBlock',
            attrs: { language: 'sql' },
            content: [
              {
                type: 'text',
                text: 'DROP TABLE dangerous_logs;',
              },
            ],
          },
        ],
      };

      const ydoc = proseMirrorAstToYDoc(originalAst);
      const { ast: recoveredAst, md: recoveredMd } = yDocToProseMirrorAstAndMd(ydoc);

      expect(recoveredAst.type).toBe('doc');
      expect(recoveredAst.content[0].type).toBe('callout');
      expect(recoveredAst.content[0].attrs.type).toBe('danger');
      expect(recoveredAst.content[0].attrs.icon).toBe('🚨');
      expect(recoveredAst.content[1].type).toBe('codeBlock');
      expect(recoveredAst.content[1].attrs.language).toBe('sql');

      expect(recoveredMd).toContain('> [!DANGER] 🚨');
      expect(recoveredMd).toContain('DROP TABLE dangerous_logs;');
    });
  });
});
