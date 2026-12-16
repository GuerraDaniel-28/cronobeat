import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CronoBeat — Juego Musical de Líneas del Tiempo",
    short_name: "CronoBeat",
    description:
      "Escucha canciones reales de YouTube Music, adivina su año original y compite en modo local u online construyendo tu línea del tiempo musical.",
    start_url: "/",
    display: "standalone",
    background_color: "#090b0e",
    theme_color: "#090b0e",
    orientation: "portrait",
    lang: "es",
    categories: ["games", "music", "entertainment"],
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
