import { describe, expect, it } from "vitest";
import { POST as createRoomPost } from "@/app/api/rooms/route";
import { GET as getRoomGet } from "@/app/api/rooms/[code]/route";
import { POST as joinRoomPost } from "@/app/api/rooms/[code]/join/route";
import { POST as startRoomPost } from "@/app/api/rooms/[code]/start/route";
import { POST as matchActionPost } from "@/app/api/matches/[id]/action/route";
import { DELETE as deleteMatch } from "@/app/api/matches/[id]/route";

describe("Online Multiplayer Rooms API (multi-device lobby + turn enforcement)", () => {
  it("creates a room, joins a second device, enforces host start and per-device turns", async () => {
    const hostSession = `dev_test_host_${Date.now()}`;
    const guestSession = `dev_test_guest_${Date.now()}`;

    // 1. Host creates room
    const createRes = await createRoomPost(
      new Request("http://localhost:3000/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hostName: "Daniel",
          deviceSessionId: hostSession,
          playlistId: "curated_global_hits",
          targetSongs: 5,
          clipDurationSeconds: 20,
          gameMode: "cascade_steal",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      room: { roomCode: string; status: string; participants: unknown[] };
    };
    const roomCode = created.room.roomCode;
    expect(roomCode).toHaveLength(6);
    expect(created.room.status).toBe("lobby");
    expect(created.room.participants).toHaveLength(1);

    // 2. Second player joins from another device
    const joinRes = await joinRoomPost(
      new Request(`http://localhost:3000/api/rooms/${roomCode}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Sofía",
          deviceSessionId: guestSession,
        }),
      }),
      { params: Promise.resolve({ code: roomCode }) }
    );
    expect(joinRes.status).toBe(200);
    const joined = (await joinRes.json()) as {
      room: { participants: Array<{ name: string }> };
    };
    expect(joined.room.participants).toHaveLength(2);

    // 3. Guest cannot start the room
    const forbiddenStart = await startRoomPost(
      new Request(`http://localhost:3000/api/rooms/${roomCode}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceSessionId: guestSession }),
      }),
      { params: Promise.resolve({ code: roomCode }) }
    );
    expect(forbiddenStart.status).toBe(403);

    // 4. Host starts the match
    const startRes = await startRoomPost(
      new Request(`http://localhost:3000/api/rooms/${roomCode}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceSessionId: hostSession }),
      }),
      { params: Promise.resolve({ code: roomCode }) }
    );
    expect(startRes.status).toBe(201);
    const started = (await startRes.json()) as {
      room: { status: string; matchId: string };
      match: {
        id: string;
        multiplayerMode: string;
        roomCode: string;
        players: Array<{ id: string; name: string; initialYear: number }>;
      };
    };
    expect(started.room.status).toBe("playing");
    expect(started.match.multiplayerMode).toBe("online_realtime");
    expect(started.match.roomCode).toBe(roomCode);
    expect(started.match.players).toHaveLength(2);
    expect(started.match.players[0].initialYear).toBeGreaterThanOrEqual(1960);
    expect(started.match.players[0].initialYear).toBeLessThanOrEqual(2025);

    const matchId = started.match.id;

    // 5. Lobby GET reflects playing status and matchId so guest devices auto-redirect
    const pollRes = await getRoomGet(
      new Request(
        `http://localhost:3000/api/rooms/${roomCode}?deviceSessionId=${guestSession}`
      ),
      { params: Promise.resolve({ code: roomCode }) }
    );
    expect(pollRes.status).toBe(200);
    const polled = (await pollRes.json()) as {
      room: { status: string; matchId: string };
    };
    expect(polled.room.status).toBe("playing");
    expect(polled.room.matchId).toBe(matchId);

    // 6. Guest (not active player) is blocked from submitting Player 1's turn
    const wrongTurnRes = await matchActionPost(
      new Request(`http://localhost:3000/api/matches/${matchId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "SUBMIT_PLACEMENT",
          intervalIndex: 0,
          deviceSessionId: guestSession,
        }),
      }),
      { params: Promise.resolve({ id: matchId }) }
    );
    expect(wrongTurnRes.status).toBe(403);

    // 7. Active player (host) submits placement successfully
    const validTurnRes = await matchActionPost(
      new Request(`http://localhost:3000/api/matches/${matchId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "SUBMIT_PLACEMENT",
          intervalIndex: 0,
          deviceSessionId: hostSession,
        }),
      }),
      { params: Promise.resolve({ id: matchId }) }
    );
    expect(validTurnRes.status).toBe(200);

    // Cleanup
    await deleteMatch(
      new Request(`http://localhost:3000/api/matches/${matchId}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: matchId }) }
    );
  });
});
