import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ULTRON Personal Voice AI",
    short_name: "ULTRON",
    description:
      "Your futuristic personal voice AI assistant with persistent memory, Meeting Mode, Morning Brief, and Google integration.",
    start_url: "/",
    display: "standalone",
    background_color: "#030306",
    theme_color: "#ff3046",
    orientation: "portrait",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
