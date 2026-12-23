/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#10100f', panel: '#171716', line: '#2e2d2a', muted: '#898780',
        paper: '#f0eee8', gold: '#d6ad68', sage: '#9ba98f', danger: '#df8375',
      },
      fontFamily: { display: ['Georgia', 'serif'], sans: ['Inter', 'ui-sans-serif', 'system-ui'] },
      boxShadow: { card: '0 20px 70px rgba(0,0,0,.22)' },
    },
  },
  plugins: [],
}
