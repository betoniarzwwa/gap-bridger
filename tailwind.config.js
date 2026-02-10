/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
      },
      colors: {
        navy: "#081A3A",
        success: "#14B86A",
        alert: "#E44A4A",
        caution: "#E3A008",
      },
      boxShadow: {
        card: "0 12px 36px rgba(8, 26, 58, 0.08)",
      },
    },
  },
  plugins: [],
};
