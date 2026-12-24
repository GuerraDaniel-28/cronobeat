import { describe, expect, it } from "vitest";
import { parseYouTubeTrackTitle } from "@/services/music/titleParser";
import { youtubeCatalogProvider } from "@/services/music/youtubeProvider";

describe("Music & YouTube Integration Services (Sections 6 & 7)", () => {
  it("extracts playlist IDs cleanly from YouTube Music, YouTube, and raw IDs", () => {
    expect(
      youtubeCatalogProvider.extractPlaylistId(
        "https://music.youtube.com/playlist?list=PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj"
      )
    ).toBe("PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj");

    expect(
      youtubeCatalogProvider.extractPlaylistId(
        "https://www.youtube.com/playlist?list=OLAK5uy_kL3_testPlaylist12345"
      )
    ).toBe("OLAK5uy_kL3_testPlaylist12345");

    expect(
      youtubeCatalogProvider.extractPlaylistId(
        "https://www.youtube.com/watch?v=fJ9rUzIMcZQ&list=PL1234567890abcdef"
      )
    ).toBe("PL1234567890abcdef");

    expect(youtubeCatalogProvider.extractPlaylistId("https://spotify.com/playlist/123")).toBeNull();
  });

  it("extracts video IDs from YouTube Music watch?v=...&si=...&drli=1, youtu.be, and dynamic radio links", () => {
    const userSharedUrl =
      "https://music.youtube.com/watch?v=cxqDzrGnhM0&si=CUKUQtRlG8v-_O0G&drli=1";
    expect(youtubeCatalogProvider.extractVideoId(userSharedUrl)).toBe("cxqDzrGnhM0");
    expect(youtubeCatalogProvider.extractMultipleVideoIds(userSharedUrl)).toEqual([
      "cxqDzrGnhM0",
    ]);
    expect(youtubeCatalogProvider.extractPlaylistId(userSharedUrl)).toBeNull();

    expect(
      youtubeCatalogProvider.extractVideoId("https://youtu.be/cxqDzrGnhM0?si=abc")
    ).toBe("cxqDzrGnhM0");

    expect(
      youtubeCatalogProvider.isDynamicRadioOrPersonalList("RDAMVMcxqDzrGnhM0")
    ).toBe(true);
    expect(
      youtubeCatalogProvider.isDynamicRadioOrPersonalList("RDcxqDzrGnhM0")
    ).toBe(true);
    expect(
      youtubeCatalogProvider.isDynamicRadioOrPersonalList(
        "PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj"
      )
    ).toBe(false);

    const multiLinks = `
      https://music.youtube.com/watch?v=cxqDzrGnhM0&si=CUKUQtRlG8v-_O0G&drli=1
      https://www.youtube.com/watch?v=fJ9rUzIMcZQ
    `;
    expect(youtubeCatalogProvider.extractMultipleVideoIds(multiLinks)).toEqual([
      "cxqDzrGnhM0",
      "fJ9rUzIMcZQ",
    ]);
  });

  it("cleans YouTube / YouTube Music titles and flags covers or karaoke", () => {
    const vevo = parseYouTubeTrackTitle(
      "Queen - Bohemian Rhapsody (Official Video Remastered)",
      "Queen Official"
    );
    expect(vevo.artist).toBe("Queen");
    expect(vevo.title).toBe("Bohemian Rhapsody");
    expect(vevo.isLikelyCoverOrLive).toBe(false);

    const monTopic = parseYouTubeTrackTitle("Amárrame", "Mon Laferte - Topic");
    expect(monTopic.artist).toBe("Mon Laferte");
    expect(monTopic.title).toBe("Amárrame");
    expect(monTopic.isTopicChannel).toBe(true);

    const karaoke = parseYouTubeTrackTitle(
      "Bohemian Rhapsody (Karaoke Instrumental Version)",
      "SingAlong Channel"
    );
    expect(karaoke.isLikelyCoverOrLive).toBe(true);

    const revisited = parseYouTubeTrackTitle(
      "Queen - Bohemian Rhapsody (Revisited)",
      "Queen Official"
    );
    expect(revisited.artist).toBe("Queen");
    expect(revisited.title).toBe("Bohemian Rhapsody");
    expect(revisited.isLikelyCoverOrLive).toBe(false);

    const taylorsVersion = parseYouTubeTrackTitle(
      "Taylor Swift - Love Story (Taylor's Version)",
      "Taylor Swift"
    );
    expect(taylorsVersion.artist).toBe("Taylor Swift");
    expect(taylorsVersion.title).toBe("Love Story");
    expect(taylorsVersion.isLikelyCoverOrLive).toBe(false);

    const otherArtistCover = parseYouTubeTrackTitle(
      "Johnny Cash - Hurt (Cover)",
      "Johnny Cash"
    );
    expect(otherArtistCover.artist).toBe("Johnny Cash");
    expect(otherArtistCover.title).toBe("Hurt");
    expect(otherArtistCover.isLikelyCoverOrLive).toBe(false);

    const noLullaby = parseYouTubeTrackTitle("No Lullaby", "SIAMES - Topic");
    expect(noLullaby.artist).toBe("SIAMES");
    expect(noLullaby.title).toBe("No Lullaby");
    expect(noLullaby.isLikelyCoverOrLive).toBe(false);
  });

  it("extracts large public YouTube playlists (>20 tracks) via lockupViewModel without an API key", async () => {
    const items = Array.from({ length: 28 }, (_, i) => {
      const vid = `vid_${String(i).padStart(7, "0")}`;
      return {
        lockupViewModel: {
          contentId: vid,
          metadata: {
            lockupMetadataViewModel: {
              title: { content: `Artist ${i} - Song Title ${i} (Official Video)` },
              metadata: {
                contentMetadataViewModel: {
                  metadataRows: [
                    {
                      metadataParts: [{ text: { content: `Artist ${i}` } }],
                    },
                  ],
                },
              },
            },
          },
        },
      };
    });

    const mockInitialData = {
      metadata: {
        playlistMetadataRenderer: {
          title: "Mega Playlist Pública Test",
          description: "Más de 25 canciones sin API key",
        },
      },
      contents: { items },
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        `<html><head></head><body><script>var ytInitialData = ${JSON.stringify(
          mockInitialData
        )};</script></body></html>`,
        { status: 200, headers: { "Content-Type": "text/html" } }
      )) as typeof fetch;

    const prevKey = process.env.YOUTUBE_API_KEY;
    delete process.env.YOUTUBE_API_KEY;
    try {
      const result = await youtubeCatalogProvider.fetchPlaylist(
        "https://music.youtube.com/playlist?list=PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj",
        { maxTracks: 80, disableDefaultApiKey: true }
      );
      expect(result.title).toBe("Mega Playlist Pública Test");
      expect(result.tracks).toHaveLength(28);
      expect(result.tracks[0].youtubeVideoId).toBe("vid_0000000");
      expect(result.tracks[27].rawTitle).toBe(
        "Artist 27 - Song Title 27 (Official Video)"
      );
      expect(result.providerNote).toContain("sin necesidad de API Key");
    } finally {
      globalThis.fetch = originalFetch;
      if (prevKey !== undefined) process.env.YOUTUBE_API_KEY = prevKey;
    }
  });
});
