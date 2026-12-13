import { NextResponse } from "next/server";
import { isGeminiConfigured } from "@/services/music/aiYearVerifier";

export async function GET() {
  const geminiConfigured = isGeminiConfigured();
  return NextResponse.json({
    geminiConfigured,
    activeEngine: geminiConfigured ? "gemini_ai_grounded" : "multi_source_consensus",
    sources: [
      ...(geminiConfigured ? ["Google Gemini IA (gemini-3.5-flash-lite)"] : []),
      "Wikidata Musical Knowledge Graph (P577)",
      "MusicBrainz Web Service v2",
      "Apple iTunes Search API",
      "Deezer Public API",
      "YouTube oEmbed Playability Check",
    ],
  });
}
