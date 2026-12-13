import { NextResponse } from "next/server";
import { z } from "zod";
import { aiSongVerifier, isGeminiConfigured } from "@/services/music/aiYearVerifier";
import { youtubeCatalogProvider } from "@/services/music/youtubeProvider";

const verifyTrackSchema = z.object({
  queryOrUrl: z.string().optional().default(""),
  title: z.string().optional().default(""),
  artist: z.string().optional().default(""),
  youtubeUrlOrId: z.string().optional().default(""),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = verifyTrackSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Datos inválidos." },
        { status: 400 }
      );
    }

    const { queryOrUrl, title, artist, youtubeUrlOrId } = parsed.data;

    // Detect a YouTube / YouTube Music video link in ANY input field!
    const ytId =
      youtubeCatalogProvider.extractVideoId(queryOrUrl) ||
      youtubeCatalogProvider.extractVideoId(youtubeUrlOrId) ||
      youtubeCatalogProvider.extractVideoId(title) ||
      "";

    let rawTitle = "";
    let channelTitle = artist.trim();
    let thumbnailUrl = "/images/sleeve-fallback.jpg";
    let isEmbeddable = false;

    if (ytId) {
      // Fetch real title & channel directly from YouTube / YouTube Music oEmbed or Data API
      const ytMeta = await youtubeCatalogProvider.fetchVideoMetadata(ytId);
      rawTitle = ytMeta.rawTitle;
      channelTitle = ytMeta.channelTitle;
      thumbnailUrl = ytMeta.thumbnailUrl;
      isEmbeddable = ytMeta.isEmbeddable;
    } else {
      const textQuery = queryOrUrl.trim() || title.trim();
      if (!textQuery) {
        return NextResponse.json(
          {
            error:
              "Pega un enlace de YouTube Music / YouTube o escribe el nombre de la canción.",
          },
          { status: 400 }
        );
      }
      rawTitle = channelTitle ? `${channelTitle} - ${textQuery}` : textQuery;
    }

    const outcome = await aiSongVerifier.verifyRawTrack(
      {
        rawTitle,
        channelTitle,
        youtubeVideoId: ytId,
        thumbnailUrl,
        isEmbeddable,
      },
      { useMusicBrainz: true }
    );

    return NextResponse.json({
      geminiConfigured: isGeminiConfigured(),
      outcome,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error ejecutando el verificador IA.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
