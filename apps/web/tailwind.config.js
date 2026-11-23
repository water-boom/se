/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f0f7f4',
          100: '#dbeef1',
          200: '#bce1d5',
          300: '#8eccb6',
          400: '#5cb194',
          500: '#287d67', // Brand Primary Green
          600: '#1f6855',
          700: '#195a47', // Brand Dark Green
          800: '#144637',
          900: '#0f352a',
          950: '#071f18',
        },
        canvas: {
          DEFAULT: '#f7f9f5', // Ivory Paper Background
          subtle: '#f4f7f1',
          pure: '#ffffff',
        },
        mint: {
          DEFAULT: '#e6f0e8', // Surface Mint Accent
          hover: '#dceddf',
          active: '#d1e5d5',
        },
        ink: {
          DEFAULT: '#203d32', // Deep Ink Typography
          secondary: '#354e44',
          muted: '#78867d',
          subtle: '#9aa59d',
        },
        hairline: {
          DEFAULT: '#e2e8e1', // Delicate Border Line
          subtle: '#edf2eb',
        },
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
          '"Helvetica Neue"',
          'sans-serif',
        ],
        mono: [
          '"SFMono-Regular"',
          'Consolas',
          '"Liberation Mono"',
          'Menlo',
          'Courier',
          'monospace',
        ],
      },
      boxShadow: {
        subtle: '0 2px 8px -2px rgba(28, 63, 45, 0.08)',
        elevated: '0 10px 32px -22px rgba(28, 63, 45, 0.24)',
        popover: '0 16px 48px -12px rgba(28, 63, 45, 0.18)',
        paper: '0 4px 24px -10px rgba(28, 63, 45, 0.08)',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'zoom-in-95': {
          from: { transform: 'scale(0.95)', opacity: '0' },
          to: { transform: 'scale(1)', opacity: '1' },
        },
        'slide-up': {
          from: { transform: 'translateY(4px)', opacity: '0' },
          to: { transform: 'translateY(0)', opacity: '1' },
        },
      },
      animation: {
        'fade-in': 'fade-in 0.15s ease-out',
        'zoom-in': 'zoom-in-95 0.15s ease-out',
        'slide-up': 'slide-up 0.15s ease-out',
      },
    },
  },
  plugins: [],
};

