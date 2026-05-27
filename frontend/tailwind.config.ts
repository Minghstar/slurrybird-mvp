import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./pages/**/*.{js,ts,jsx,tsx}", "./components/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        charcoal: {
          DEFAULT: "#1b1f24",
          soft: "#252a33",
          deep: "#12151a",
        },
        cream: {
          DEFAULT: "#f4f1ea",
          muted: "#e3ded4",
        },
        safety: "#f2c84b",
        field: "#2f9c6b",
        stripe: "#c9b48a",
      },
      fontFamily: {
        sans: ["var(--font-sb)", "system-ui", "sans-serif"],
      },
      boxShadow: {
        panel: "0 12px 40px rgba(0,0,0,0.35)",
      },
    },
  },
  plugins: [],
};

export default config;
