import { Node, mergeAttributes } from '@tiptap/core';

export type CalloutType = 'info' | 'success' | 'warning' | 'danger';

export interface CalloutOptions {
  HTMLAttributes: Record<string, any>;
  defaultType: CalloutType;
}

export const CALLOUT_DEFAULT_ICONS: Record<CalloutType, string> = {
  info: '💡',
  success: '✅',
  warning: '⚠️',
  danger: '🚨',
};

export const CALLOUT_TYPE_LABELS: Record<CalloutType, string> = {
  info: '信息提示 (Info)',
  success: '成功提示 (Success)',
  warning: '警告提示 (Warning)',
  danger: '危险提示 (Danger)',
};

export const CALLOUT_STYLE_THEMES: Record<
  CalloutType,
  {
    bg: string;
    border: string;
    text: string;
    accent: string;
  }
> = {
  info: {
    bg: '#f0f7ff',
    border: '#bae0ff',
    text: '#1d39c4',
    accent: '#0958d9',
  },
  success: {
    bg: '#f6ffed',
    border: '#b7eb8f',
    text: '#135200',
    accent: '#389e0d',
  },
  warning: {
    bg: '#fffbe6',
    border: '#ffe58f',
    text: '#873800',
    accent: '#d46b08',
  },
  danger: {
    bg: '#fff1f0',
    border: '#ffa39e',
    text: '#820014',
    accent: '#cf1322',
  },
};

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    callout: {
      setCallout: (attributes?: { type?: CalloutType; icon?: string }) => ReturnType;
      toggleCallout: (attributes?: { type?: CalloutType; icon?: string }) => ReturnType;
      unsetCallout: () => ReturnType;
      updateCalloutAttrs: (attributes: { type?: CalloutType; icon?: string }) => ReturnType;
    };
  }
}

export const CalloutExtension = Node.create<CalloutOptions>({
  name: 'callout',

  group: 'block',

  content: 'block+',

  defining: true,

  addOptions() {
    return {
      HTMLAttributes: {},
      defaultType: 'info',
    };
  },

  addAttributes() {
    return {
      type: {
        default: this.options.defaultType,
        parseHTML: (element) => {
          const type =
            element.getAttribute('data-callout-type') ||
            element.getAttribute('data-type');
          if (
            type &&
            ['info', 'success', 'warning', 'danger'].includes(type.toLowerCase())
          ) {
            return type.toLowerCase() as CalloutType;
          }
          return this.options.defaultType;
        },
        renderHTML: (attributes) => ({
          'data-callout-type': attributes.type || this.options.defaultType,
        }),
      },
      icon: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-callout-icon') || null,
        renderHTML: (attributes) => {
          if (!attributes.icon) return {};
          return {
            'data-callout-icon': attributes.icon,
          };
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="callout"]',
      },
      {
        tag: 'div.syncnote-callout',
      },
      {
        tag: 'aside.callout',
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const type = (node.attrs.type as CalloutType) || this.options.defaultType;
    const icon = node.attrs.icon || CALLOUT_DEFAULT_ICONS[type] || '💡';

    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': 'callout',
        'data-callout-type': type,
        'data-callout-icon': icon,
        class: `syncnote-callout callout-${type}`,
      }),
      [
        'div',
        {
          class: 'callout-icon',
          contenteditable: 'false',
        },
        icon,
      ],
      [
        'div',
        {
          class: 'callout-content',
        },
        0,
      ],
    ];
  },

  addCommands() {
    return {
      setCallout:
        (attributes) =>
        ({ commands }) => {
          const type = attributes?.type || this.options.defaultType;
          const icon = attributes?.icon || CALLOUT_DEFAULT_ICONS[type];
          return commands.wrapIn(this.name, { type, icon });
        },
      toggleCallout:
        (attributes) =>
        ({ editor, commands }) => {
          if (editor.isActive(this.name)) {
            if (!attributes || editor.isActive(this.name, attributes)) {
              return commands.lift(this.name);
            }
            return commands.updateAttributes(this.name, attributes);
          }
          const type = attributes?.type || this.options.defaultType;
          const icon = attributes?.icon || CALLOUT_DEFAULT_ICONS[type];
          return commands.wrapIn(this.name, { type, icon });
        },
      unsetCallout:
        () =>
        ({ commands }) => {
          return commands.lift(this.name);
        },
      updateCalloutAttrs:
        (attributes) =>
        ({ commands }) => {
          return commands.updateAttributes(this.name, attributes);
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-c': () => this.editor.commands.toggleCallout(),
    };
  },
});
