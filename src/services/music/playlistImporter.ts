import { deduplicateSongs } from "@/domain/gameEngine";
import type { PlaylistRecord, RejectedTrackReport, SongMetadata } from "@/domain/types";
import { aiSongVerifier, generateGeminiRadioSuggestions } from "./aiYearVerifier";
import { normalizeForComparison, parseYouTubeTrackTitle } from "./titleParser";
import type { PlaylistImportResult, RawPlaylistTrack } from "./types";
import { youtubeCatalogProvider } from "./youtubeProvider";

const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";

export interface ImportPlaylistOptions {
  apiKey?: string;
  geminiApiKey?: string;
  maxTracks?: number;
  enableMusicBrainzCrossCheck?: boolean;
  initialVerifyLimit?: number;
}

function buildPendingCandidateSong(raw: RawPlaylistTrack): SongMetadata | null {
  const parsed = parseYouTubeTrackTitle(raw.rawTitle, raw.channelTitle);
  if (parsed.isLikelyCoverOrLive || !parsed.title || parsed.title.length < 2) {
    return null;
  }

  return {
    id: `yt_${raw.youtubeVideoId}`,
    title: parsed.title,
    artist: parsed.artist || raw.channelTitle || "Artista por verificar",
    originalYear: 2000,
    album: parsed.title,
    coverUrl: raw.thumbnailUrl || "/images/sleeve-fallback.jpg",
    youtubeVideoId: raw.youtubeVideoId,
    playbackUrl: `https://www.youtube.com/watch?v=${raw.youtubeVideoId}`,
    previewAudioUrl: null,
    genre: "Pop",
    decade: 2000,
    yearSource: "Pendiente de verificación IA en turno",
    yearConfidence: "unverified_candidate",
    releaseType: "single",
    rawChannelTitle: raw.channelTitle || null,
    isEmbeddable: raw.isEmbeddable,
    verificationStatus: "pending",
    aiVerification: null,
  };
}

/**
 * Resolves a suggested `{ artist, title }` companion track against live Apple iTunes Search API
 * to obtain a real studio recording, cover art, and official playable preview audio URL.
 * Marked as `verificationStatus: "pending"` so the Per-Turn AI Gatekeeper audits its exact
 * original release year via Gemini IA + Wikidata + MusicBrainz + iTunes right before playback!
 */
async function resolveRadioCompanionFromITunes(
  artist: string,
  title: string
): Promise<SongMetadata | null> {
  try {
    const u = new URL(ITUNES_SEARCH_URL);
    u.searchParams.set("term", `${artist} ${title}`);
    u.searchParams.set("entity", "song");
    u.searchParams.set("limit", "5");

    const res = await fetch(u.toString(), { signal: AbortSignal.timeout(6500) });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      results?: Array<{
        trackId?: number;
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        releaseDate?: string;
        primaryGenreName?: string;
        artworkUrl100?: string;
        previewUrl?: string;
      }>;
    };

    const nonOrigRe =
      /\b(karaoke|instrumental|nightcore|slowed|reverb|sped\s*up|parody|parodia)\b/i;

    const hit = (json.results ?? []).find(
      (item) =>
        item.trackId &&
        item.trackName &&
        item.artistName &&
        item.previewUrl &&
        item.releaseDate &&
        !nonOrigRe.test(item.trackName)
    );
    if (!hit || !hit.previewUrl || !hit.trackName || !hit.artistName) return null;

    const yearMatch = (hit.releaseDate ?? "").match(/^(\d{4})/);
    const prelimYear = yearMatch ? Number(yearMatch[1]) : 2000;
    const coverUrl = hit.artworkUrl100
      ? hit.artworkUrl100.replace(/100x100bb\.(jpg|png)$/i, "600x600bb.$1")
      : "/images/sleeve-fallback.jpg";

    return {
      id: `itunes_${hit.trackId}`,
      title: hit.trackName,
      artist: hit.artistName,
      originalYear: prelimYear,
      album: hit.collectionName || hit.trackName,
      coverUrl,
      youtubeVideoId: null,
      playbackUrl: hit.previewUrl,
      previewAudioUrl: hit.previewUrl,
      genre: hit.primaryGenreName || "Pop",
      decade: Math.floor(prelimYear / 10) * 10,
      yearSource: "Pendiente de verificación IA en turno",
      yearConfidence: "unverified_candidate",
      releaseType: "single",
      itunesTrackId: String(hit.trackId),
      isEmbeddable: false,
      verificationStatus: "pending",
      aiVerification: null,
    };
  } catch {
    return null;
  }
}

/**
 * Fallback companion discovery via Apple iTunes artist/genre search when Gemini key is absent.
 */
async function fetchFallbackITunesCompanions(
  seedArtist: string,
  seedGenre: string
): Promise<SongMetadata[]> {
  const queries = [seedArtist, `${seedGenre} hits`, "rock pop clásicos"];
  const collected: SongMetadata[] = [];

  for (const term of queries) {
    try {
      const u = new URL(ITUNES_SEARCH_URL);
      u.searchParams.set("term", term);
      u.searchParams.set("entity", "song");
      u.searchParams.set("limit", "10");

      const res = await fetch(u.toString(), { signal: AbortSignal.timeout(6500) });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        results?: Array<{
          trackId?: number;
          trackName?: string;
          artistName?: string;
          collectionName?: string;
          releaseDate?: string;
          primaryGenreName?: string;
          artworkUrl100?: string;
          previewUrl?: string;
        }>;
      };

      for (const hit of json.results ?? []) {
        if (!hit.trackId || !hit.trackName || !hit.artistName || !hit.previewUrl) continue;
        if (
          /\b(karaoke|instrumental|nightcore|slowed|reverb|sped\s*up|parody|parodia)\b/i.test(
            hit.trackName
          )
        ) {
          continue;
        }
        const yr = Number((hit.releaseDate ?? "").slice(0, 4)) || 2000;
        collected.push({
          id: `itunes_${hit.trackId}`,
          title: hit.trackName,
          artist: hit.artistName,
          originalYear: yr,
          album: hit.collectionName || hit.trackName,
          coverUrl: hit.artworkUrl100
            ? hit.artworkUrl100.replace(/100x100bb\.(jpg|png)$/i, "600x600bb.$1")
            : "/images/sleeve-fallback.jpg",
          youtubeVideoId: null,
          playbackUrl: hit.previewUrl,
          previewAudioUrl: hit.previewUrl,
          genre: hit.primaryGenreName || seedGenre,
          decade: Math.floor(yr / 10) * 10,
          yearSource: "Pendiente de verificación IA en turno",
          yearConfidence: "unverified_candidate",
          releaseType: "single",
          itunesTrackId: String(hit.trackId),
          isEmbeddable: false,
          verificationStatus: "pending",
          aiVerification: null,
        });
      }
    } catch {
      continue;
    }
  }

  return collected;
}

/**
 * Orchestrates importing a YouTube / YouTube Music URL:
 * - Static playlists (`?list=PL...`): imports tracks, AI-verifies an upfront batch, and queues
 *   the remainder for turn-by-turn AI verification.
 * - Single song or Dynamic Radio links (`music.youtube.com/watch?v=...&drli=1` or `youtu.be/...`):
 *   verifies the pasted seed song immediately with Gemini IA + Wikidata + MusicBrainz + iTunes,
 *   and builds a real multi-decade Radio Mix around it so a full Hitster match can be played!
 */
export async function importAndVerifyPlaylist(
  urlOrId: string,
  options?: ImportPlaylistOptions
): Promise<PlaylistImportResult> {
  const rawPlaylist = await youtubeCatalogProvider.fetchPlaylist(urlOrId, {
    apiKey: options?.apiKey,
    maxTracks: options?.maxTracks ?? 50,
  });

  // SPECIAL FLOW: Single YouTube Music song / Dynamic Radio link (e.g. watch?v=cxqDzrGnhM0&drli=1)
  if (rawPlaylist.tracks.length === 1) {
    const seedRaw = rawPlaylist.tracks[0];
    const seedOutcome = await aiSongVerifier.verifyRawTrack(seedRaw, {
      geminiApiKey: options?.geminiApiKey,
      useMusicBrainz: true,
    });

    if (seedOutcome.status === "rejected") {
      return {
        playlist: {
          id: `pl_${rawPlaylist.externalPlaylistId}`,
          title: rawPlaylist.title,
          description: rawPlaylist.description,
          sourceType: rawPlaylist.sourceType,
          sourceUrl: rawPlaylist.sourceUrl,
          externalPlaylistId: rawPlaylist.externalPlaylistId,
          coverUrl: rawPlaylist.coverUrl,
          totalScanned: 1,
          totalVerified: 0,
          totalRejected: 1,
          songs: [],
          createdAt: new Date().toISOString(),
        },
        rejectedTracks: [seedOutcome.report],
        providerNote: rawPlaylist.providerNote,
      };
    }

    const seedSong = seedOutcome.song;

    // Curate multi-decade companion Radio Mix tracks via Gemini IA (or iTunes fallback)
    const suggestions = await generateGeminiRadioSuggestions(
      {
        artist: seedSong.artist,
        title: seedSong.title,
        year: seedSong.originalYear,
        genre: seedSong.genre,
      },
      { geminiApiKey: options?.geminiApiKey, count: 22 }
    );

    let companionCandidates: SongMetadata[] = [];
    if (suggestions.length > 0) {
      for (let i = 0; i < suggestions.length; i += 6) {
        const batch = suggestions.slice(i, i + 6);
        const resolved = await Promise.all(
          batch.map((s) => resolveRadioCompanionFromITunes(s.artist, s.title))
        );
        for (const song of resolved) {
          if (song) companionCandidates.push(song);
        }
      }
    }

    if (companionCandidates.length < 8) {
      const fallbackCompanions = await fetchFallbackITunesCompanions(
        seedSong.artist,
        seedSong.genre
      );
      companionCandidates = [...companionCandidates, ...fallbackCompanions];
    }

    // Fully AI-verify the first 4 companion songs right away so decade range is confirmed immediately;
    // remaining companions stay 'pending' and get AI-verified turn-by-turn before playing!
    const seedNormKey = `${normalizeForComparison(seedSong.artist)}::${normalizeForComparison(
      seedSong.title
    )}`;
    const filteredCompanions = companionCandidates.filter(
      (c) =>
        `${normalizeForComparison(c.artist)}::${normalizeForComparison(c.title)}` !==
        seedNormKey
    );

    const immediateBatch = filteredCompanions.slice(0, 4);
    const deferredBatch = filteredCompanions.slice(4, 24);
    const verifiedImmediate: SongMetadata[] = [];
    const rejectedTracks: RejectedTrackReport[] = [];

    const immediateOutcomes = await Promise.all(
      immediateBatch.map((c) =>
        aiSongVerifier.verifyCandidateSong(c, {
          geminiApiKey: options?.geminiApiKey,
        })
      )
    );
    for (const out of immediateOutcomes) {
      if (out.status === "verified") {
        verifiedImmediate.push(out.song);
      } else {
        rejectedTracks.push(out.report);
      }
    }

    const radioSongs = deduplicateSongs([
      seedSong,
      ...verifiedImmediate,
      ...deferredBatch,
    ]);

    const playlist: PlaylistRecord = {
      id: `pl_${rawPlaylist.externalPlaylistId}`,
      title: `Radio YouTube Music: ${seedSong.title} — ${seedSong.artist}`,
      description: `Canción semilla verificada (${seedSong.originalYear}) + Radio Mix multi-década verificada canción por canción con IA.`,
      sourceType: rawPlaylist.sourceType,
      sourceUrl: rawPlaylist.sourceUrl,
      externalPlaylistId: rawPlaylist.externalPlaylistId,
      coverUrl: seedSong.coverUrl || rawPlaylist.coverUrl || "/images/sleeve-fallback.jpg",
      totalScanned: 1 + immediateBatch.length + deferredBatch.length,
      totalVerified: radioSongs.length,
      totalRejected: rejectedTracks.length,
      songs: radioSongs,
      createdAt: new Date().toISOString(),
    };

    return {
      playlist,
      rejectedTracks,
      providerNote: `Canción verificada por IA: "${seedSong.title}" de ${seedSong.artist} (${seedSong.originalYear}, ${seedSong.yearSource}). Se generó automáticamente una Radio Mix con ${radioSongs.length} canciones reales para tu partida (cada pista se verifica con IA antes de sonar).`,
    };
  }

  // STANDARD FLOW: Playlist or multi-song link list
  const acceptedSongs: SongMetadata[] = [];
  const rejectedTracks: RejectedTrackReport[] = [];

  const initialVerifyLimit = options?.initialVerifyLimit ?? 6;
  const upfrontTracks = rawPlaylist.tracks.slice(0, initialVerifyLimit);
  const deferredTracks = rawPlaylist.tracks.slice(initialVerifyLimit);

  const batchSize = 4;
  for (let i = 0; i < upfrontTracks.length; i += batchSize) {
    const batch = upfrontTracks.slice(i, i + batchSize);
    const outcomes = await Promise.all(
      batch.map((track) =>
        aiSongVerifier.verifyRawTrack(track, {
          geminiApiKey: options?.geminiApiKey,
          useMusicBrainz: options?.enableMusicBrainzCrossCheck,
        })
      )
    );

    for (const outcome of outcomes) {
      if (outcome.status === "verified") {
        acceptedSongs.push(outcome.song);
      } else {
        rejectedTracks.push(outcome.report);
      }
    }
  }

  for (const raw of deferredTracks) {
    const pending = buildPendingCandidateSong(raw);
    if (pending) {
      acceptedSongs.push(pending);
    } else {
      rejectedTracks.push({
        rawTitle: raw.rawTitle,
        youtubeVideoId: raw.youtubeVideoId,
        reason:
          "Descartada automáticamente: versión no original (cover, karaoke o título no válido).",
      });
    }
  }

  const uniqueSongs = deduplicateSongs(acceptedSongs);
  const verifiedUpfrontCount = uniqueSongs.filter(
    (s) => s.verificationStatus === "ai_verified"
  ).length;
  const pendingProgressiveCount = uniqueSongs.filter(
    (s) => s.verificationStatus === "pending"
  ).length;

  const progressiveNote =
    pendingProgressiveCount > 0
      ? ` (${verifiedUpfrontCount} verificadas al instante y ${pendingProgressiveCount} en cola para verificación IA canción por canción durante la partida).`
      : ` (${verifiedUpfrontCount} canciones verificadas con año original y audio listo).`;

  const playlist: PlaylistRecord = {
    id: `pl_${rawPlaylist.externalPlaylistId}`,
    title: rawPlaylist.title,
    description: rawPlaylist.description,
    sourceType: rawPlaylist.sourceType,
    sourceUrl: rawPlaylist.sourceUrl,
    externalPlaylistId: rawPlaylist.externalPlaylistId,
    coverUrl:
      rawPlaylist.coverUrl || uniqueSongs[0]?.coverUrl || "/images/sleeve-fallback.jpg",
    totalScanned: rawPlaylist.tracks.length,
    totalVerified: uniqueSongs.length,
    totalRejected: rejectedTracks.length,
    songs: uniqueSongs,
    createdAt: new Date().toISOString(),
  };

  return {
    playlist,
    rejectedTracks,
    providerNote: `${rawPlaylist.providerNote}${progressiveNote}`,
  };
}
