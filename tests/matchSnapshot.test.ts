import { describe, expect, it } from "vitest";
import { POST as createMatchPost } from "@/app/api/matches/route";
import {
  DELETE as deleteMatch,
  GET as getMatch,
  POST as restoreMatchPost,
} from "@/app/api/matches/[id]/route";
import { POST as matchActionPost } from "@/app/api/matches/[id]/action/route";
import { sealMatchSnapshot, unsealMatchSnapshot } from "@/lib/matchSnapshot";
import { createMatch, getPresetConfigForMode } from "@/domain/gameEngine";

describe("Encrypted Match Snapshot Recovery (prevents serverless 404 'Partida no encontrada')", () => {
  it("seals and unseals match state safely while rejecting tampered tokens or wrong match IDs", () => {
    const sample = createMatch({
      id: "match_snap_unit_1",
      players: [
        { name: "Ana", initialYear: 1990 },
        { name: "Luis", initialYear: 2005 },
      ],
      config: {
        ...getPresetConfigForMode("cascade_steal"),
        targetSongs: 5,
        clipDurationSeconds: 20,
        playbackPreference: "spoiler_free_audio",
        playlistId: "curated_global_hits",
        playlistTitle: "Global Hits",
      },
      songs: [
        {
          id: "song_1",
          title: "Secret Song",
          artist: "Secret Artist",
          originalYear: 1999,
          album: "Secret Album",
          coverUrl: "https://example.com/c.jpg",
          youtubeVideoId: "abc12345678",
          playbackUrl: "https://example.com/p",
          previewAudioUrl: "https://example.com/a.m4a",
          genre: "Pop",
          decade: 1990,
          yearSource: "iTunes",
          yearConfidence: "verified_single_source",
          releaseType: "single",
          isEmbeddable: true,
        },
      ],
    });

    const token = sealMatchSnapshot(sample);
    // Opaque token must never leak secret title or artist in plaintext
    expect(token).not.toContain("Secret Song");
    expect(token).not.toContain("Secret Artist");

    const restored = unsealMatchSnapshot(token, "match_snap_unit_1");
    expect(restored?.id).toBe("match_snap_unit_1");
    expect(restored?.players).toHaveLength(2);
    expect(restored?.currentSong?.originalYear).toBe(1999);

    // Wrong match ID rejected
    expect(unsealMatchSnapshot(token, "other_match_id")).toBeNull();

    // Tampered token rejected
    const flipped = token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA");
    expect(unsealMatchSnapshot(flipped, "match_snap_unit_1")).toBeNull();
  });

  it("transparently recovers a vanished match on cold-start GET->POST restore and POST /action", async () => {
    // 1. Create a real match and capture its snapshot
    const createRes = await createMatchPost(
      new Request("http://localhost:3000/api/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playlistId: "curated_global_hits",
          players: [{ name: "Ana" }, { name: "Carlos" }],
          targetSongs: 5,
          gameMode: "standard",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      match: { id: string; roundNumber: number };
      matchSnapshot: string;
    };
    const matchId = created.match.id;
    expect(created.matchSnapshot).toBeTruthy();

    // 2. Simulate Vercel cold-start: delete match from DB
    await deleteMatch(
      new Request(`http://localhost:3000/api/matches/${matchId}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: matchId }) }
    );

    const missingGet = await getMatch(
      new Request(`http://localhost:3000/api/matches/${matchId}`),
      { params: Promise.resolve({ id: matchId }) }
    );
    expect(missingGet.status).toBe(404);

    // 3. Submit placement directly with snapshot -> auto-restores and returns 200 OK!
    const actionRes = await matchActionPost(
      new Request(`http://localhost:3000/api/matches/${matchId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "SUBMIT_PLACEMENT",
          intervalIndex: 0,
          matchSnapshot: created.matchSnapshot,
        }),
      }),
      { params: Promise.resolve({ id: matchId }) }
    );
    expect(actionRes.status).toBe(200);
    const acted = (await actionRes.json()) as {
      match: { id: string; status: string };
      matchSnapshot: string;
    };
    expect(acted.match.id).toBe(matchId);
    expect(acted.match.status).toBe("revealing");
    expect(acted.matchSnapshot).toBeTruthy();

    // 4. Delete again and verify POST /api/matches/[id] restore endpoint
    await deleteMatch(
      new Request(`http://localhost:3000/api/matches/${matchId}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: matchId }) }
    );
    const restoreRes = await restoreMatchPost(
      new Request(`http://localhost:3000/api/matches/${matchId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matchSnapshot: acted.matchSnapshot }),
      }),
      { params: Promise.resolve({ id: matchId }) }
    );
    expect(restoreRes.status).toBe(200);
    const restored = (await restoreRes.json()) as { match: { id: string; status: string } };
    expect(restored.match.status).toBe("revealing");

    // Cleanup
    await deleteMatch(
      new Request(`http://localhost:3000/api/matches/${matchId}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: matchId }) }
    );
  });
});
