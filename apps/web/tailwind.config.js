/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'rgb(var(--nt-canvas-rgb) / <alpha-value>)',
        sidebar: 'rgb(var(--nt-sidebar-rgb) / <alpha-value>)',
        surface: 'rgb(var(--nt-surface-rgb) / <alpha-value>)',
        subtle: 'rgb(var(--nt-subtle-bg-rgb) / <alpha-value>)',
        ink: {
          DEFAULT: 'rgb(var(--nt-ink-rgb) / <alpha-value>)',
          muted: 'rgb(var(--nt-muted-rgb) / <alpha-value>)',
          subtle: 'rgb(var(--nt-subtle-rgb) / <alpha-value>)',
        },
        line: {
          DEFAULT: 'var(--nt-line)',
          strong: 'var(--nt-line-strong)',
        },
        accent: {
          DEFAULT: 'rgb(var(--nt-accent-rgb) / <alpha-value>)',
          deep: 'rgb(var(--nt-accent-deep-rgb) / <alpha-value>)',
          soft: 'var(--nt-accent-soft)',
          border: 'var(--nt-accent-border)',
          btn: 'rgb(var(--nt-accent-btn-rgb) / <alpha-value>)',
          'btn-hover': 'rgb(var(--nt-accent-btn-hover-rgb) / <alpha-value>)',
        },
        status: {
          ready: 'rgb(var(--nt-status-ready-rgb) / <alpha-value>)',
          wip: 'rgb(var(--nt-status-wip-rgb) / <alpha-value>)',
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
