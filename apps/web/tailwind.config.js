/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--nt-canvas)',
        sidebar: 'var(--nt-sidebar)',
        surface: 'var(--nt-surface)',
        subtle: 'var(--nt-subtle-bg)',
        ink: {
          DEFAULT: 'var(--nt-ink)',
          muted: 'var(--nt-muted)',
          subtle: 'var(--nt-subtle)',
        },
        line: {
          DEFAULT: 'var(--nt-line)',
          strong: 'var(--nt-line-strong)',
        },
        accent: {
          DEFAULT: 'var(--nt-accent)',
          deep: 'var(--nt-accent-deep)',
          soft: 'var(--nt-accent-soft)',
          border: 'var(--nt-accent-border)',
          btn: 'var(--nt-accent-btn)',
          'btn-hover': 'var(--nt-accent-btn-hover)',
        },
        status: {
          ready: 'var(--nt-status-ready)',
          wip: 'var(--nt-status-wip)',
        },
        hover: 'var(--nt-hover)',
        active: 'var(--nt-active)',
      },
      fontFamily: {
        sans: [
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          'sans-serif',
        ],
        serif: [
          '"Newsreader"',
          '"Noto Serif SC"',
          'Georgia',
          '"Songti SC"',
          '"STSong"',
          '"Noto Serif CJK SC"',
          'serif',
        ],
        mono: [
          '"JetBrains Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Consolas',
          'monospace',
        ],
      },
      boxShadow: {
        ambient: 'var(--nt-shadow-ambient)',
        float: 'var(--nt-shadow-float)',
        modal: 'var(--nt-shadow)',
      },
      borderRadius: {
        sm: '5px',
        md: '7px',
        lg: '10px',
        xl: '14px',
      },
    },
  },
  plugins: [],
};
