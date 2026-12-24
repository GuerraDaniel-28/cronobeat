import { describe, expect, it } from "vitest";
import { toClientMatchView } from "@/domain/clientView";
import {
  advanceAfterReveal,
  createMatch,
  getPresetConfigForMode,
  submitPlacement,
} from "@/domain/gameEngine";
import { findCorrectInterval } from "@/domain/timeline";
import type { SongMetadata } from "@/domain/types";
import { aiSongVerifier } from "@/services/music/aiYearVerifier";
import { ensureVerifiedPlayableCurrentSong } from "@/services/music/progressiveMatchGatekeeper";

function makeMockFetch(options?: {
  geminiResponse?: Record<string, unknown>;
  audioOk?: boolean;
  youtubeOk?: boolean;
  knownTracks?: Record<
    string,
    { year: number; artist: string; title: string; album: string; qid: string }
  >;
}): typeof fetch {
  const audioOk = options?.audioOk ?? true;
  const youtubeOk = options?.youtubeOk ?? true;
  const known = options?.knownTracks ?? {
    "bohemian rhapsody": {
      year: 1975,
      artist: "Queen",
      title: "Bohemian Rhapsody",
      album: "A Night at the Opera",
      qid: "Q187745",
    },
    "take on me": {
      year: 1985,
      artist: "a-ha",
      title: "Take On Me",
      album: "Hunting High and Low",
      qid: "Q827354",
    },
  };

  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();

    // 1. Google Gemini API
    if (url.includes("generativelanguage.googleapis.com")) {
      const headers = new Headers(init?.headers);
      expect(headers.get("Authorization")).toMatch(/^Bearer\s+\S+/);

      if (!options?.geminiResponse) {
        return new Response("Not configured", { status: 403 });
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify(options.geminiResponse),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    // 2. Wikidata search & entities
    if (url.includes("wikidata.org/w/api.php")) {
      const u = new URL(url);
      const action = u.searchParams.get("action");
      if (action === "wbsearchentities") {
        const q = (u.searchParams.get("search") || "").toLowerCase();
        const hit = Object.entries(known).find(([k]) => q.includes(k));
        if (!hit) {
          return new Response(JSON.stringify({ search: [] }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            search: [
              {
                id: hit[1].qid,
                label: hit[1].title,
                description: `${hit[1].year} song by ${hit[1].artist}`,
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (action === "wbgetentities") {
        const ids = (u.searchParams.get("ids") || "").split("|");
        const entities: Record<string, unknown> = {};
        for (const id of ids) {
          const hit = Object.values(known).find((v) => v.qid === id);
          if (hit) {
            entities[id] = {
              id,
              labels: {
                es: { value: hit.title },
                en: { value: hit.title },
              },
              descriptions: {
                es: { value: `canción de ${hit.artist} de ${hit.year}` },
                en: { value: `${hit.year} song by ${hit.artist}` },
              },
              claims: {
                P175: [{ mainsnak: { datavalue: { value: { id: "Q1" } } } }],
                P577: [
                  {
                    mainsnak: {
                      datavalue: { value: { time: `+${hit.year}-10-31T00:00:00Z` } },
                    },
                  },
                ],
              },
            };
          }
        }
        return new Response(JSON.stringify({ entities }), { status: 200 });
      }
    }

    // 3. Apple iTunes Search API
    if (url.includes("itunes.apple.com/search")) {
      const u = new URL(url);
      const term = (u.searchParams.get("term") || "").toLowerCase();
      const hit = Object.entries(known).find(([k]) => term.includes(k));
      if (!hit) {
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      const isBrokenTrack = term.includes("brokenstream");
      return new Response(
        JSON.stringify({
          results: [
            {
              trackId: 1001,
              trackName: hit[1].title,
              artistName: hit[1].artist,
              collectionName: hit[1].album,
              releaseDate: `${hit[1].year}-10-31T12:00:00Z`,
              primaryGenreName: "Rock",
              artworkUrl100: "https://example.com/100x100bb.jpg",
              previewUrl: isBrokenTrack
                ? "https://cdn.example.com/broken-404.m4a"
                : "https://cdn.example.com/valid-preview.m4a",
            },
          ],
        }),
        { status: 200 }
      );
    }

    // 4. Deezer API
    if (url.includes("api.deezer.com")) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }

    // 5. MusicBrainz API
    if (url.includes("musicbrainz.org")) {
      return new Response(JSON.stringify({ "release-groups": [] }), { status: 200 });
    }

    // 6. YouTube oEmbed check
    if (url.includes("youtube.com/oembed")) {
      if (!youtubeOk || url.includes("vid_broken")) {
        return new Response("Not Found", { status: 404 });
      }
      return new Response(JSON.stringify({ title: "OK" }), { status: 200 });
    }

    // 7. Audio preview stream check
    if (url.includes("cdn.example.com")) {
      if (!audioOk || url.includes("broken-404")) {
        return new Response("Not Found", { status: 404 });
      }
      return new Response(null, { status: 200 });
    }

    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;
}

function makePendingCandidate(
  id: string,
  artist: string,
  title: string,
  ytId: string | null
): SongMetadata {
  return {
    id,
    title,
    artist,
    originalYear: 2000,
    album: title,
    coverUrl: "/images/sleeve-fallback.jpg",
    youtubeVideoId: ytId,
    playbackUrl: ytId ? `https://www.youtube.com/watch?v=${ytId}` : "",
    previewAudioUrl: null,
    genre: "Pop",
    decade: 2000,
    yearSource: "Pendiente",
    yearConfidence: "unverified_candidate",
    releaseType: "single",
    isEmbeddable: Boolean(ytId),
    verificationStatus: "pending",
    aiVerification: null,
  };
}

describe("AI Song Year & Playability Verifier + Progressive Turn Gatekeeper", () => {
  it("verifies authentic songs via Google Gemini AI + Wikidata + iTunes and records full audit", async () => {
    const mockFetch = makeMockFetch({
      geminiResponse: {
        isAuthenticSong: true,
        verdict: "verified",
        originalYear: 1975,
        canonicalTitle: "Bohemian Rhapsody",
        canonicalArtist: "Queen",
        originalAlbum: "A Night at the Opera",
        confidence: 0.99,
        reasoningEs:
          "Sencillo original de Queen lanzado en octubre de 1975 (confirmado en Wikidata Q187745 e iTunes).",
      },
    });

    const outcome = await aiSongVerifier.verifyRawTrack(
      {
        rawTitle: "Queen - Bohemian Rhapsody (Official Video Remastered)",
        channelTitle: "Queen Official",
        youtubeVideoId: "fJ9rUzIMcZQ",
        thumbnailUrl: "https://i.ytimg.com/vi/fJ9rUzIMcZQ/hqdefault.jpg",
        isEmbeddable: true,
      },
      {
        geminiApiKey: "proxy-swapped-stand-in-token",
        fetchImpl: mockFetch,
      }
    );

    expect(outcome.status).toBe("verified");
    if (outcome.status === "verified") {
      expect(outcome.song.originalYear).toBe(1975);
      expect(outcome.song.verificationStatus).toBe("ai_verified");
      expect(outcome.song.aiVerification?.engine).toBe("gemini_ai_grounded");
      expect(outcome.song.aiVerification?.confidence).toBe(0.99);
      expect(outcome.song.aiVerification?.playableAudioVerified).toBe(true);
      expect(outcome.song.aiVerification?.playableYoutubeVerified).toBe(true);
      expect(outcome.song.wikidataId).toBe("Q187745");
    }
  });

  it("rejects tracks when Gemini AI flags low confidence or unplayable streams", async () => {
    // Low confidence from Gemini -> REJECTED
    const lowConfFetch = makeMockFetch({
      geminiResponse: {
        isAuthenticSong: true,
        verdict: "rejected",
        originalYear: null,
        canonicalTitle: "Mystery Dubious Mix",
        canonicalArtist: "Unknown DJ",
        originalAlbum: "",
        confidence: 0.42,
        reasoningEs: "No se puede verificar el año original de este remix no oficial.",
      },
    });

    const rejectedByAi = await aiSongVerifier.verifyRawTrack(
      {
        rawTitle: "Queen - Bohemian Rhapsody",
        channelTitle: "Unknown DJ",
        youtubeVideoId: "fJ9rUzIMcZQ",
        thumbnailUrl: "",
        isEmbeddable: true,
      },
      { geminiApiKey: "stand-in-token", fetchImpl: lowConfFetch }
    );
    expect(rejectedByAi.status).toBe("rejected");

    // Valid metadata in Wikidata/iTunes, but BOTH audio preview and YouTube oEmbed are dead -> REJECTED!
    const deadStreamsFetch = makeMockFetch({
      audioOk: false,
      youtubeOk: false,
    });
    const rejectedDeadStream = await aiSongVerifier.verifyRawTrack(
      {
        rawTitle: "Queen - Bohemian Rhapsody",
        channelTitle: "Queen Official",
        youtubeVideoId: "fJ9rUzIMcZQ",
        thumbnailUrl: "",
        isEmbeddable: true,
      },
      { geminiApiKey: "", fetchImpl: deadStreamsFetch }
    );
    expect(rejectedDeadStream.status).toBe("rejected");
  });

  it("progressively verifies songs turn-by-turn and NEVER plays unverified or broken tracks", async () => {
    const mockFetch = makeMockFetch({
      knownTracks: {
        "bohemian rhapsody": {
          year: 1975,
          artist: "Queen",
          title: "Bohemian Rhapsody",
          album: "A Night at the Opera",
          qid: "Q187745",
        },
        "brokenstream song": {
          year: 1982,
          artist: "Test Artist",
          title: "Brokenstream Song",
          album: "Studio LP",
          qid: "Q999999",
        },
        "take on me": {
          year: 1985,
          artist: "a-ha",
          title: "Take On Me",
          album: "Hunting High and Low",
          qid: "Q827354",
        },
      },
    });

    const deckCandidates: SongMetadata[] = [
      // 1. Karaoke -> must be skipped!
      makePendingCandidate("c1_karaoke", "Singers", "Bohemian Rhapsody (Karaoke)", "vid_ok_0001"),
      // 2. Unverifiable unknown track -> must be skipped!
      makePendingCandidate("c2_unknown", "Nobody XYZ", "Invented Track 9999", "vid_ok_0002"),
      // 3. Valid 1975 Queen track -> MUST become Round 1 song!
      makePendingCandidate("c3_queen", "Queen", "Bohemian Rhapsody", "fJ9rUzIMcZQ"),
      // 4. Valid year but broken audio & broken YouTube -> must be skipped before Round 2!
      makePendingCandidate("c4_broken", "Test Artist", "Brokenstream Song", "vid_broken1"),
      // 5. Valid 1985 a-ha track -> MUST become Round 2 song!
      makePendingCandidate("c5_aha", "a-ha", "Take On Me", "djV11Xbc914"),
    ];

    // Preserve deterministic deck order by returning 0.999 in rng (Fisher-Yates identity swap i <-> i)
    const identityRng = () => 0.99999;

    let match = createMatch({
      players: [
        { name: "Sofía", initialYear: 1990 },
        { name: "Carlos", initialYear: 1980 },
      ],
      config: {
        ...getPresetConfigForMode("cascade_steal"),
        targetSongs: 5,
        clipDurationSeconds: 30,
        playbackPreference: "spoiler_free_audio",
        playlistId: "pl_test",
        playlistTitle: "Playlist Mixta con Pistas Dudosas",
      },
      songs: deckCandidates,
      rng: identityRng,
    });

    // Before gatekeeper, raw shuffled deck[0] was c1_karaoke
    expect(match.currentSong?.id).toBe("c1_karaoke");

    // Run Progressive AI Gatekeeper for Round 1
    match = await ensureVerifiedPlayableCurrentSong(match, {
      geminiApiKey: "",
      fetchImpl: mockFetch,
    });

    // c1_karaoke and c2_unknown were discarded without EVER being played!
    expect(match.currentSong?.id).toBe("c3_queen");
    expect(match.currentSong?.originalYear).toBe(1975);
    expect(match.currentSong?.verificationStatus).toBe("ai_verified");
    expect(match.discardedBeforeCurrentTurn).toBe(2);
    expect(match.discardedSongIds).toEqual(["c1_karaoke", "c2_unknown"]);
    expect(match.usedSongIds).toEqual(["c3_queen"]);
    expect(match.songsHeardCount).toBe(1);

    // Anti-spoiler check on ClientMatchView
    const clientRound1 = toClientMatchView(match);
    expect(clientRound1.blindTrack?.aiVerified).toBe(true);
    expect(clientRound1.blindTrack?.discardedBeforeThisTurn).toBe(2);
    expect(clientRound1.totalDiscardedCount).toBe(2);
    expect(JSON.stringify(clientRound1.blindTrack)).not.toContain("Bohemian Rhapsody");

    // Sofía answers Round 1 correctly (1975 < 1990 -> interval 0)
    const correctIdx = findCorrectInterval(match.players[0].timeline, 1975).index;
    match = submitPlacement(match, correctIdx);
    expect(match.status).toBe("revealing");

    // Advance to Round 2 -> c4_broken has dead streams so gatekeeper must discard it and deal c5_aha!
    match = advanceAfterReveal(match);
    match = await ensureVerifiedPlayableCurrentSong(match, {
      geminiApiKey: "",
      fetchImpl: mockFetch,
    });

    expect(match.roundNumber).toBe(2);
    expect(match.currentSong?.id).toBe("c5_aha");
    expect(match.currentSong?.originalYear).toBe(1985);
    expect(match.discardedBeforeCurrentTurn).toBe(1);
    expect(match.discardedSongIds).toEqual(["c1_karaoke", "c2_unknown", "c4_broken"]);
    expect(match.songsHeardCount).toBe(2);
  });

  it("verifies covers by another artist using THAT artist's first year and maps remasters/revisited to the same artist's first version", async () => {
    const coverMockFetch = makeMockFetch({
      knownTracks: {
        hurt: {
          year: 2002,
          artist: "Johnny Cash",
          title: "Hurt",
          album: "American IV: The Man Comes Around",
          qid: "Q1155551",
        },
        "bohemian rhapsody": {
          year: 1975,
          artist: "Queen",
          title: "Bohemian Rhapsody",
          album: "A Night at the Opera",
          qid: "Q187745",
        },
      },
      geminiResponse: {
        isAuthenticSong: true,
        verdict: "verified",
        originalYear: 2002,
        canonicalTitle: "Hurt",
        canonicalArtist: "Johnny Cash",
        originalAlbum: "American IV: The Man Comes Around",
        confidence: 0.98,
        reasoningEs:
          "Cover interpretado por Johnny Cash; su primera versión oficial fue lanzada en 2002 (no 1994 de Nine Inch Nails).",
      },
    });

    const coverOutcome = await aiSongVerifier.verifyRawTrack(
      {
        rawTitle: "Johnny Cash - Hurt (Cover)",
        channelTitle: "Johnny Cash",
        youtubeVideoId: "8AHCfZTRGiI",
        thumbnailUrl: "https://i.ytimg.com/vi/8AHCfZTRGiI/hqdefault.jpg",
        isEmbeddable: true,
      },
      {
        geminiApiKey: "proxy-swapped-stand-in-token",
        fetchImpl: coverMockFetch,
      }
    );

    expect(coverOutcome.status).toBe("verified");
    if (coverOutcome.status === "verified") {
      expect(coverOutcome.song.artist).toBe("Johnny Cash");
      expect(coverOutcome.song.title).toBe("Hurt");
      expect(coverOutcome.song.originalYear).toBe(2002);
    }

    const revisitedMockFetch = makeMockFetch({
      geminiResponse: {
        isAuthenticSong: true,
        verdict: "verified",
        originalYear: 1975,
        canonicalTitle: "Bohemian Rhapsody",
        canonicalArtist: "Queen",
        originalAlbum: "A Night at the Opera",
        confidence: 0.99,
        reasoningEs:
          "Versión revisitada/remasterizada del mismo artista (Queen); se usa el año de su primera versión original (1975).",
      },
    });

    const revisitedOutcome = await aiSongVerifier.verifyRawTrack(
      {
        rawTitle: "Queen - Bohemian Rhapsody (2011 Remaster) [Revisited]",
        channelTitle: "Queen Official",
        youtubeVideoId: "fJ9rUzIMcZQ",
        thumbnailUrl: "https://i.ytimg.com/vi/fJ9rUzIMcZQ/hqdefault.jpg",
        isEmbeddable: true,
      },
      {
        geminiApiKey: "proxy-swapped-stand-in-token",
        fetchImpl: revisitedMockFetch,
      }
    );

    expect(revisitedOutcome.status).toBe("verified");
    if (revisitedOutcome.status === "verified") {
      expect(revisitedOutcome.song.title).toBe("Bohemian Rhapsody");
      expect(revisitedOutcome.song.originalYear).toBe(1975);
    }
  });
});
