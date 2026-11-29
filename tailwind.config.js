/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        xuan: {
          bg: '#F4EDE1',
          paper: '#FAF6EE',
          card: '#FDFBF7',
          border: '#D5C5AA',
          borderDark: '#A89373',
          ink: '#1F1A17',
          inkLight: '#5C5044',
          inkMuted: '#8B7D6B',
          cinnabar: '#A63429',
          cinnabarDark: '#7F231A',
          jade: '#295B46',
          jadeDark: '#1C4131',
          gold: '#9B7235',
          goldLight: '#C8A25B',
          night: '#161310',
        }
      },
      fontFamily: {
        serif: ['Noto Serif TC', 'Songti TC', 'STSong', 'serif'],
      },
      boxShadow: {
        paper: '0 8px 30px rgba(43, 35, 29, 0.08)',
        card: '0 4px 16px rgba(43, 35, 29, 0.06)',
        stamp: '0 2px 10px rgba(166, 52, 41, 0.25)',
      }
    },
  },
  plugins: [],
}
