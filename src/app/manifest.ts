import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Blink POS",
    short_name: "Blink POS",
    description: "The in-shop till for Blink merchants.",
    start_url: "/home",
    display: "standalone",
    background_color: "#F6F7F9",
    theme_color: "#EE335F",
    icons: [
      { src: "/icon.png", sizes: "512x512", type: "image/png" },
      { src: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
