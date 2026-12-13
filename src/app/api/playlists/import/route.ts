import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository } from "@/db";
import { importAndVerifyPlaylist } from "@/services/music/playlistImporter";

const importSchema = z.object({
  url: z.string().min(5, "Introduce un enlace o ID de playlist de YouTube Music válido."),
  apiKey: z.string().optional(),
  maxTracks: z.number().int().min(5).max(150).optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = importSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Parámetros inválidos." },
        { status: 400 }
      );
    }

    const result = await importAndVerifyPlaylist(parsed.data.url, {
      apiKey: parsed.data.apiKey,
      maxTracks: parsed.data.maxTracks ?? 40,
    });

    if (result.playlist.songs.length === 0) {
      return NextResponse.json(
        {
          error:
            "Ninguna canción de esta playlist pudo verificarse con un año de lanzamiento original fiable.",
          rejectedTracks: result.rejectedTracks,
          providerNote: result.providerNote,
        },
        { status: 422 }
      );
    }

    const repo = await getRepository();
    await repo.savePlaylist(result.playlist);

    const years = result.playlist.songs.map((s) => s.originalYear);
    return NextResponse.json({
      playlist: {
        id: result.playlist.id,
        title: result.playlist.title,
        description: result.playlist.description,
        sourceType: result.playlist.sourceType,
        sourceUrl: result.playlist.sourceUrl,
        coverUrl: result.playlist.coverUrl,
        totalScanned: result.playlist.totalScanned,
        totalVerified: result.playlist.songs.length,
        totalRejected: result.rejectedTracks.length,
        minYear: Math.min(...years),
        maxYear: Math.max(...years),
        decades: Array.from(new Set(result.playlist.songs.map((s) => s.decade))).sort(
          (a, b) => a - b
        ),
        createdAt: result.playlist.createdAt,
      },
      rejectedTracks: result.rejectedTracks,
      providerNote: result.providerNote,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error importando la playlist de YouTube Music.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
