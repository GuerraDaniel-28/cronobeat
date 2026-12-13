import { NextResponse } from "next/server";
import { getRepository } from "@/db";
import { isGeminiConfigured } from "@/services/music/aiYearVerifier";

export async function GET() {
  try {
    const repo = await getRepository();
    const playlists = await repo.listPlaylists();

    const summaries = playlists.map((pl) => {
      const eligibleSongs = pl.songs.filter((s) => s.verificationStatus !== "rejected");
      const verifiedSongs = eligibleSongs.filter(
        (s) => s.verificationStatus !== "pending"
      );
      const years = (verifiedSongs.length > 0 ? verifiedSongs : eligibleSongs).map(
        (s) => s.originalYear
      );
      const minYear = years.length ? Math.min(...years) : null;
      const maxYear = years.length ? Math.max(...years) : null;
      const decades = Array.from(
        new Set(
          (verifiedSongs.length > 0 ? verifiedSongs : eligibleSongs).map((s) => s.decade)
        )
      ).sort((a, b) => a - b);

      return {
        id: pl.id,
        title: pl.title,
        description: pl.description,
        sourceType: pl.sourceType,
        sourceUrl: pl.sourceUrl,
        coverUrl: pl.coverUrl,
        totalScanned: pl.totalScanned,
        totalVerified: eligibleSongs.length,
        aiVerifiedCount: eligibleSongs.filter((s) => s.verificationStatus === "ai_verified")
          .length,
        pendingVerificationCount: eligibleSongs.filter(
          (s) => s.verificationStatus === "pending"
        ).length,
        totalRejected:
          pl.totalRejected +
          pl.songs.filter((s) => s.verificationStatus === "rejected").length,
        minYear,
        maxYear,
        decades,
        createdAt: pl.createdAt,
      };
    });

    return NextResponse.json({
      backend: repo.backendName,
      hasServerYouTubeApiKey: Boolean(process.env.YOUTUBE_API_KEY?.trim()),
      hasServerGeminiApiKey: isGeminiConfigured(),
      playlists: summaries,
    });
  } catch (err) {
    console.error("GET /api/playlists error:", err);
    return NextResponse.json(
      { error: "No se pudieron cargar las playlists verificadas." },
      { status: 500 }
    );
  }
}
