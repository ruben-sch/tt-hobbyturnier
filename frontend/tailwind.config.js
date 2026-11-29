/** @type {import('tailwindcss').Config} */

// Design tokens live as CSS variables in src/index.css (light app, dark
// Hallen-Monitor), so every component uses the same few names in both themes.
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        ground: token('ground'),   // page background
        surface: token('surface'), // cards
        raised: token('raised'),   // insets inside a card, table heads
        ink: token('ink'),         // text, primary button
        muted: token('muted'),     // labels, meta (4.5:1 on ground)
        faint: token('faint'),     // inactive, placeholders
        line: token('line'),       // hairlines and borders
        win: token('win'),         // the one accent: live, winner, done
        draw: token('draw'),       // draw (2:2)
        danger: token('danger'),   // destructive actions, errors
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['"Barlow Condensed"', 'Inter', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        label: ['0.8125rem', { lineHeight: '1.125rem' }], // 13px
      },
    },
  },
  plugins: [],
}
