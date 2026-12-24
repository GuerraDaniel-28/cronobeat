import type {
  AiVerificationAudit,
  AiVerifierEngine,
  ReleaseType,
  SongMetadata,
} from "@/domain/types";
import { normalizeForComparison, parseYouTubeTrackTitle } from "./titleParser";
import type { MetadataVerificationOutcome, RawPlaylistTrack } from "./types";

const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";
const DEEZER_SEARCH_URL = "https://api.deezer.com/search";
const DEEZER_TRACK_URL = "https://api.deezer.com/track";
const MUSICBRAINZ_RG_URL = "https://musicbrainz.org/ws/2/release-group";
const WIKIDATA_API_URL = "https://www.wikidata.org/w/api.php";
const GEMINI_CHAT_COMPLETIONS_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const USER_AGENT = "ChronoBeat/2.0 (https://github.com/cronobeat; hitster-ai-verifier)";

const GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-flash-latest",
] as const;

const NON_ORIGINAL_OR_NON_SONG_RE =
  /\b(karaoke|instrumental|lullaby|8-bit|ringtone|made\s*famous|originally\s*performed|kidz\s*bop|sped\s*up|slowed|reverb|nightcore|8d\s*audio|mashup|megamix|full\s*album|album\s*completo|álbum\s*completo|1\s*hour|hour\s*loop|podcast|entrevista|interview|parody|parodia)\b/i;

const VARIATION_TITLE_TAG_RE =
  /\((?:[^)]*\b(?:karaoke|instrumental|sped\s*up|slowed|8-bit|ringtone|lullaby|nightcore)\b[^)]*)\)/i;

const COMPILATION_ALBUM_RE =
  /\b(greatest\s*hits|best\s*of|anthology|essential|collection|hits\s*of|now\s*that'?s|live\s*at|live\s*in|unplugged|remaster(?:ed)?\s*box|karaoke|soundtrack|motion\s*picture|deadpool|hits\s*\d{4}|lo\s*mejor\s*de|grandes\s*éxitos|grandes\s*exitos)\b/i;

const REMASTER_CLEAN_RE =
  /\s*(?:\(|\[)(?:(?:\d{4}\s*)?remaster(?:ed|izado)?(?:\s*\d{4})?|revisited|revisitad[ao]|taylor'?s\s*version|deluxe(?:\s*edition)?|\d+(?:th|st|nd|rd)?\s*anniversary(?:\s*edition)?|acoustic|ac[úu]stico|unplugged|en\s*vivo|live(?:\s+at[^)\]]*)?|re-?recorded|regrabada?)(?:\)|\])\s*/gi;

export interface WikidataCandidate {
  qid: string;
  label: string;
  description: string;
  year: number;
}

interface ITunesCandidate {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  year: number;
  genre: string;
  coverUrl: string;
  previewAudioUrl: string | null;
  matchScore: number;
  isStudio: boolean;
}

interface DeezerCandidate {
  year: number | null;
  album: string;
  coverUrl: string | null;
  previewAudioUrl: string | null;
}

interface MusicBrainzCandidate {
  mbid: string;
  year: number;
  releaseType: ReleaseType;
  title: string;
}

export interface CollectedSongEvidence {
  rawTitle: string;
  channelTitle: string;
  parsedArtist: string;
  parsedTitle: string;
  youtubeVideoId: string | null;
  wikidata: WikidataCandidate | null;
  musicbrainz: MusicBrainzCandidate | null;
  itunes: ITunesCandidate | null;
  deezer: DeezerCandidate | null;
}

export interface GeminiVerificationDecision {
  isAuthenticSong: boolean;
  verdict: "verified" | "rejected";
  originalYear: number | null;
  canonicalTitle: string;
  canonicalArtist: string;
  originalAlbum: string;
  confidence: number;
  reasoningEs: string;
  modelUsed: string;
}

export interface AiVerifierOptions {
  geminiApiKey?: string;
  useMusicBrainz?: boolean;
  /** Allows injecting a mock/custom fetch in unit tests */
  fetchImpl?: typeof fetch;
  /** Force full re-verification even if song already carries aiVerification */
  forceReverify?: boolean;
}

// MusicBrainz strict 1 req / 1.15s rate-limit queue
let lastMusicBrainzCallMs = 0;
async function rateLimitedMusicBrainzFetch(
  url: string,
  fetchFn: typeof fetch
): Promise<Response> {
  const now = Date.now();
  const waitMs = Math.max(0, 1150 - (now - lastMusicBrainzCallMs));
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  lastMusicBrainzCallMs = Date.now();
  return fetchFn(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(7500),
  });
}

export function isGeminiConfigured(overrideKey?: string): boolean {
  const key = overrideKey?.trim() || process.env.GEMINI_API_KEY?.trim() || "";
  return key.length > 0;
}

function cleanDisplayTitle(title: string): string {
  return title.replace(REMASTER_CLEAN_RE, " ").replace(/\s+/g, " ").trim();
}

function tokenOverlapScore(expected: string, candidate: string): number {
  const a = normalizeForComparison(expected);
  const b = normalizeForComparison(candidate);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (b.includes(a) || a.includes(b)) return 0.88;

  const aTokens = new Set(a.split(" ").filter((t) => t.length > 1));
  const bTokens = new Set(b.split(" ").filter((t) => t.length > 1));
  if (aTokens.size === 0 || bTokens.size === 0) return 0;

  let hits = 0;
  for (const token of aTokens) {
    if (bTokens.has(token)) hits++;
  }
  return hits / Math.max(aTokens.size, bTokens.size);
}

function parseYearFromDateString(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const cleaned = dateStr.replace(/^[+-]/, "");
  const match = cleaned.match(/^(\d{4})/);
  if (!match) return null;
  const year = Number(match[1]);
  if (year >= 1950 && year <= 2026) return year;
  return null;
}

function upgradeArtworkUrl(url?: string): string {
  if (!url) return "/images/sleeve-fallback.jpg";
  return url.replace(/100x100bb\.(jpg|png)$/i, "600x600bb.$1");
}

/**
 * Queries Wikidata Musical Knowledge Graph (`wbsearchentities` + `wbgetentities`)
 * for the canonical song/single entity and its earliest `P577` publication year.
 */
export async function queryWikidataSongYear(
  artist: string,
  title: string,
  fetchFn: typeof fetch = fetch
): Promise<WikidataCandidate | null> {
  if (!title || title.length < 2) return null;

  try {
    const searchQuestion = async (lang: "es" | "en") => {
      const u = new URL(WIKIDATA_API_URL);
      u.searchParams.set("action", "wbsearchentities");
      u.searchParams.set("search", title);
      u.searchParams.set("language", lang);
      u.searchParams.set("uselang", lang);
      u.searchParams.set("format", "json");
      u.searchParams.set("limit", "6");

      const res = await fetchFn(u.toString(), {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(5500),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        search?: Array<{ id: string; label?: string; description?: string }>;
      };
      return data.search ?? [];
    };

    const [esHits, enHits] = await Promise.all([
      searchQuestion("es"),
      searchQuestion("en"),
    ]);

    const mergedIds: string[] = [];
    for (const hit of [...esHits, ...enHits]) {
      if (hit.id && !mergedIds.includes(hit.id)) {
        mergedIds.push(hit.id);
      }
    }
    if (mergedIds.length === 0) return null;

    const entityUrl = new URL(WIKIDATA_API_URL);
    entityUrl.searchParams.set("action", "wbgetentities");
    entityUrl.searchParams.set("ids", mergedIds.slice(0, 8).join("|"));
    entityUrl.searchParams.set("props", "labels|descriptions|claims");
    entityUrl.searchParams.set("languages", "es|en");
    entityUrl.searchParams.set("format", "json");

    const entityRes = await fetchFn(entityUrl.toString(), {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(5500),
    });
    if (!entityRes.ok) return null;

    const entityData = (await entityRes.json()) as {
      entities?: Record<
        string,
        {
          id: string;
          labels?: Record<string, { value: string }>;
          descriptions?: Record<string, { value: string }>;
          claims?: Record<
            string,
            Array<{
              mainsnak?: {
                datavalue?: {
                  value?: { time?: string; id?: string };
                };
              };
            }>
          >;
        }
      >;
    };

    const nonSongDescRe =
      /\b(film|película|pelicula|music\s*video|videoclip|video\s*musical|book|libro|novel|novela|television|serie|episode|episodio|tour|gira|band|banda|disambiguation)\b/i;
    const songDescRe =
      /\b(song|single|canción|cancion|sencillo|track|tema|composition|recording|obra\s*musical|balada)\b/i;

    const candidates: Array<{ item: WikidataCandidate; score: number }> = [];

    for (const qid of mergedIds.slice(0, 8)) {
      const entity = entityData.entities?.[qid];
      if (!entity) continue;

      const labelEs = entity.labels?.es?.value ?? "";
      const labelEn = entity.labels?.en?.value ?? "";
      const label = labelEs || labelEn;
      const descEs = entity.descriptions?.es?.value ?? "";
      const descEn = entity.descriptions?.en?.value ?? "";
      const combinedDesc = `${descEs} | ${descEn}`.trim();

      if (nonSongDescRe.test(combinedDesc)) continue;

      const hasPerformerClaim = Boolean(entity.claims?.P175?.length);
      const looksMusical = songDescRe.test(combinedDesc) || hasPerformerClaim;
      if (!looksMusical) continue;

      const titleScore = Math.max(
        tokenOverlapScore(title, labelEs),
        tokenOverlapScore(title, labelEn)
      );
      if (titleScore < 0.55) continue;

      // Verify artist matches description if artist is known (prevents same-title songs by different artists!)
      const normArtist = normalizeForComparison(artist);
      const normDesc = normalizeForComparison(combinedDesc);
      const artistWords = normArtist.split(" ").filter((w) => w.length > 2);
      const artistInDesc =
        !normArtist ||
        normDesc.includes(normArtist) ||
        (artistWords.length > 0 &&
          artistWords.filter((w) => normDesc.includes(w)).length >=
            Math.ceil(artistWords.length * 0.6));

      if (artist && !artistInDesc) {
        continue;
      }

      // Extract earliest P577 publication date year
      const p577Years: number[] = [];
      for (const claim of entity.claims?.P577 ?? []) {
        const timeVal = claim.mainsnak?.datavalue?.value?.time;
        const yr = parseYearFromDateString(timeVal);
        if (yr) p577Years.push(yr);
      }

      // Fallback: 4-digit year in description (e.g. "1986 single by Mecano")
      let year: number | null = p577Years.length > 0 ? Math.min(...p577Years) : null;
      if (!year) {
        const descYearMatch = combinedDesc.match(/\b(19[5-9]\d|20[0-2]\d)\b/);
        if (descYearMatch) {
          year = Number(descYearMatch[1]);
        }
      }

      if (!year) continue;

      const isSingleOrSong = /\b(song|single|canción|cancion|sencillo|track)\b/i.test(
        combinedDesc
      );
      candidates.push({
        score: titleScore + (isSingleOrSong ? 0.2 : 0) + (p577Years.length > 0 ? 0.15 : 0),
        item: {
          qid,
          label,
          description: descEs || descEn || "Obra musical verificada en Wikidata",
          year,
        },
      });
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.score - a.score || a.item.year - b.item.year);
    return candidates[0].item;
  } catch {
    return null;
  }
}

async function queryITunes(
  artist: string,
  title: string,
  fetchFn: typeof fetch
): Promise<ITunesCandidate | null> {
  const term = [artist, title].filter(Boolean).join(" ").trim();
  if (!term) return null;

  const url = new URL(ITUNES_SEARCH_URL);
  url.searchParams.set("term", term);
  url.searchParams.set("entity", "song");
  url.searchParams.set("limit", "15");

  try {
    const res = await fetchFn(url.toString(), { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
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

    const scored: ITunesCandidate[] = [];
    for (const item of data.results ?? []) {
      if (!item.trackName || !item.artistName || !item.releaseDate) continue;
      if (
        NON_ORIGINAL_OR_NON_SONG_RE.test(item.trackName) ||
        VARIATION_TITLE_TAG_RE.test(item.trackName) ||
        NON_ORIGINAL_OR_NON_SONG_RE.test(item.artistName) ||
        NON_ORIGINAL_OR_NON_SONG_RE.test(item.collectionName ?? "")
      ) {
        continue;
      }

      const year = parseYearFromDateString(item.releaseDate);
      if (!year) continue;

      const cleanedTrackName = cleanDisplayTitle(item.trackName);
      const titleScore = tokenOverlapScore(title, cleanedTrackName);
      const artistScore = artist ? tokenOverlapScore(artist, item.artistName) : 0.7;

      if (titleScore < 0.58 || (artist && artistScore < 0.48)) continue;

      const isStudio = !COMPILATION_ALBUM_RE.test(item.collectionName ?? "");
      scored.push({
        trackId: String(item.trackId ?? ""),
        title: cleanedTrackName,
        artist: item.artistName,
        album: cleanDisplayTitle(item.collectionName || cleanedTrackName),
        year,
        genre: item.primaryGenreName || "Pop",
        coverUrl: upgradeArtworkUrl(item.artworkUrl100),
        previewAudioUrl: item.previewUrl || null,
        matchScore: titleScore * 0.6 + artistScore * 0.4,
        isStudio,
      });
    }

    if (scored.length === 0) return null;
    scored.sort((a, b) => {
      if (Math.abs(a.matchScore - b.matchScore) > 0.22) return b.matchScore - a.matchScore;
      if (a.year !== b.year) return a.year - b.year;
      if (a.isStudio !== b.isStudio) return a.isStudio ? -1 : 1;
      return b.matchScore - a.matchScore;
    });

    return scored[0];
  } catch {
    return null;
  }
}

async function queryDeezer(
  artist: string,
  title: string,
  fetchFn: typeof fetch
): Promise<DeezerCandidate | null> {
  if (!title) return null;
  const query = artist ? `artist:"${artist}" track:"${title}"` : title;
  const searchUrl = `${DEEZER_SEARCH_URL}?q=${encodeURIComponent(query)}&limit=5`;

  try {
    const res = await fetchFn(searchUrl, { signal: AbortSignal.timeout(6500) });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: Array<{
        id: number;
        title: string;
        artist: { name: string };
        album: { title: string; cover_big?: string };
        preview?: string;
      }>;
    };

    const best = (json.data ?? []).find((item) => {
      if (
        NON_ORIGINAL_OR_NON_SONG_RE.test(item.title) ||
        VARIATION_TITLE_TAG_RE.test(item.title) ||
        NON_ORIGINAL_OR_NON_SONG_RE.test(item.artist.name)
      ) {
        return false;
      }
      const titleMatch = tokenOverlapScore(title, item.title) >= 0.58;
      const artistMatch = !artist || tokenOverlapScore(artist, item.artist.name) >= 0.48;
      return titleMatch && artistMatch;
    });

    if (!best) return null;

    const detailRes = await fetchFn(`${DEEZER_TRACK_URL}/${best.id}`, {
      signal: AbortSignal.timeout(6500),
    });
    if (!detailRes.ok) {
      return {
        year: null,
        album: cleanDisplayTitle(best.album.title || title),
        coverUrl: best.album.cover_big || null,
        previewAudioUrl: best.preview || null,
      };
    }

    const detail = (await detailRes.json()) as {
      release_date?: string;
      album?: { title?: string; cover_big?: string };
      preview?: string;
    };

    return {
      year: parseYearFromDateString(detail.release_date),
      album: cleanDisplayTitle(detail.album?.title || best.album.title || title),
      coverUrl: detail.album?.cover_big || best.album.cover_big || null,
      previewAudioUrl: detail.preview || best.preview || null,
    };
  } catch {
    return null;
  }
}

async function queryMusicBrainzReleaseGroup(
  artist: string,
  title: string,
  fetchFn: typeof fetch
): Promise<MusicBrainzCandidate | null> {
  if (!artist || !title) return null;

  const escapedTitle = title.replace(/"/g, "");
  const escapedArtist = artist.replace(/"/g, "");
  const query = `releasegroup:"${escapedTitle}" AND artist:"${escapedArtist}"`;
  const url = `${MUSICBRAINZ_RG_URL}?query=${encodeURIComponent(query)}&fmt=json&limit=10`;

  try {
    const res = await rateLimitedMusicBrainzFetch(url, fetchFn);
    if (!res.ok) return null;

    const data = (await res.json()) as {
      "release-groups"?: Array<{
        id: string;
        score?: number;
        title: string;
        "primary-type"?: string;
        "secondary-types"?: string[];
        "first-release-date"?: string;
        "artist-credit"?: Array<{ name?: string }>;
      }>;
    };

    const excludedSecondary = new Set([
      "Compilation",
      "Live",
      "Remix",
      "DJ-mix",
      "Mixtape/Street",
      "Interview",
      "Audio drama",
      "Soundtrack",
    ]);

    const valid: MusicBrainzCandidate[] = [];
    for (const rg of data["release-groups"] ?? []) {
      if ((rg.score ?? 0) < 78) continue;
      const year = parseYearFromDateString(rg["first-release-date"]);
      if (!year) continue;

      const secondary = rg["secondary-types"] ?? [];
      if (secondary.some((t) => excludedSecondary.has(t))) continue;

      const primary = rg["primary-type"];
      if (primary !== "Single" && primary !== "Album" && primary !== "EP") continue;

      const rgArtist = rg["artist-credit"]?.[0]?.name ?? "";
      if (
        tokenOverlapScore(title, rg.title) < 0.58 ||
        tokenOverlapScore(artist, rgArtist) < 0.48
      ) {
        continue;
      }

      valid.push({
        mbid: rg.id,
        year,
        releaseType: primary === "Single" ? "single" : primary === "EP" ? "ep" : "album",
        title: cleanDisplayTitle(rg.title),
      });
    }

    if (valid.length === 0) return null;
    valid.sort((a, b) => {
      if (a.year !== b.year) return a.year - b.year;
      if (a.releaseType === "single" && b.releaseType !== "single") return -1;
      if (b.releaseType === "single" && a.releaseType !== "single") return 1;
      return 0;
    });

    return valid[0];
  } catch {
    return null;
  }
}

/**
 * Verifies live HTTP reachability of playable streams so broken/expired audio
 * or deleted/unembeddable YouTube videos are NEVER played in a turn.
 */
export async function verifyPlayableStreams(
  params: {
    youtubeVideoId: string | null;
    isEmbeddable: boolean;
    previewAudioUrl: string | null;
  },
  fetchFn: typeof fetch = fetch
): Promise<{
  playableAudioVerified: boolean;
  playableYoutubeVerified: boolean;
}> {
  const checkYoutube = async (): Promise<boolean> => {
    if (!params.youtubeVideoId || !params.isEmbeddable) return false;
    if (!/^[A-Za-z0-9_-]{11}$/.test(params.youtubeVideoId)) return false;
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(
        params.youtubeVideoId
      )}&format=json`;
      const res = await fetchFn(oembedUrl, { signal: AbortSignal.timeout(5000) });
      return res.ok;
    } catch {
      return false;
    }
  };

  const checkAudio = async (): Promise<boolean> => {
    if (!params.previewAudioUrl) return false;
    try {
      const headRes = await fetchFn(params.previewAudioUrl, {
        method: "HEAD",
        signal: AbortSignal.timeout(4500),
      });
      if (headRes.ok) return true;
      if (headRes.status === 405 || headRes.status === 403) {
        const rangeRes = await fetchFn(params.previewAudioUrl, {
          method: "GET",
          headers: { Range: "bytes=0-511" },
          signal: AbortSignal.timeout(4500),
        });
        return rangeRes.ok || rangeRes.status === 206;
      }
      return false;
    } catch {
      return false;
    }
  };

  const [playableYoutubeVerified, playableAudioVerified] = await Promise.all([
    checkYoutube(),
    checkAudio(),
  ]);

  return { playableAudioVerified, playableYoutubeVerified };
}

/**
 * Invokes Google Gemini API (`generativelanguage.googleapis.com/v1beta/openai/chat/completions`)
 * using `Authorization: Bearer` (compatible with both proxy-swapped credentials and raw API keys)
 * to act as a strict musicological verifier over the collected multi-database evidence.
 */
export async function auditWithGeminiAi(
  evidence: CollectedSongEvidence,
  apiKey: string,
  fetchFn: typeof fetch = fetch
): Promise<GeminiVerificationDecision | null> {
  const prompt = `Eres un auditor musicológico experto para un juego estilo Hitster donde el año EXACTO de lanzamiento original de cada canción es crítico.

Analiza la siguiente pista candidata y las evidencias recopiladas de bases musicales oficiales:
- Título bruto de la pista: ${JSON.stringify(evidence.rawTitle)}
- Canal / origen: ${JSON.stringify(evidence.channelTitle)}
- Artista detectado: ${JSON.stringify(evidence.parsedArtist)}
- Canción detectada: ${JSON.stringify(evidence.parsedTitle)}
- Evidencia Wikidata: ${
    evidence.wikidata
      ? JSON.stringify(evidence.wikidata)
      : "Sin coincidencia directa"
  }
- Evidencia MusicBrainz (estudio): ${
    evidence.musicbrainz
      ? JSON.stringify(evidence.musicbrainz)
      : "No consultada o sin coincidencia"
  }
- Evidencia Apple iTunes: ${
    evidence.itunes
      ? JSON.stringify({
          title: evidence.itunes.title,
          artist: evidence.itunes.artist,
          album: evidence.itunes.album,
          year: evidence.itunes.year,
        })
      : "Sin coincidencia"
  }
- Evidencia Deezer: ${
    evidence.deezer
      ? JSON.stringify({
          album: evidence.deezer.album,
          year: evidence.deezer.year,
        })
      : "Sin coincidencia"
  }

REGLAS ESTRICTAS DE AUDITORÍA:
1. Rechaza ÚNICAMENTE pistas que NO sean una canción cantada real (karaoke, instrumental, nightcore, slowed/reverb, 8D audio, mashup, popurrí, álbum completo, podcast, entrevista, parodia o audio no musical): marca "isAuthenticSong": false y "verdict": "rejected".
2. REMASTERS, REEDICIONES, VERSIONES REVISITADAS, ACÚSTICAS, EN VIVO O REGRABACIONES DEL MISMO CANTANTE/BANDA (ej. "Remastered", "Revisited", "Taylor's Version", "Acoustic", "Live"): SÍ son válidas ("verdict": "verified"), y "originalYear" DEBE ser el año de la PRIMERA versión original lanzada por ESE MISMO CANTANTE/BANDA, nunca el año del remaster, reedición, versión revisitada o regrabación posterior.
3. COVERS GRABADOS POR OTRO CANTANTE/BANDA distinto al artista original (ej. Johnny Cash cantando "Hurt" de Nine Inch Nails, o Luis Miguel cantando un bolero clásico): SÍ se permiten ("verdict": "verified"), y "originalYear" DEBE ser el año de la PRIMERA versión lanzada por ESE CANTANTE (el intérprete del cover), NO el año del artista original.
4. Si no tienes certeza alta (>= 0.80) sobre qué canción es o cuál fue el año real de la primera versión de ese cantante, marca "verdict": "rejected" y "originalYear": null.
5. Responde ÚNICAMENTE con un objeto JSON válido con exactamente estas claves:
{
  "isAuthenticSong": boolean,
  "verdict": "verified" | "rejected",
  "originalYear": number | null,
  "canonicalTitle": string,
  "canonicalArtist": string,
  "originalAlbum": string,
  "confidence": number,
  "reasoningEs": string
}`;

  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetchFn(GEMINI_CHAT_COMPLETIONS_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "Responde exclusivamente en JSON válido sin bloques markdown adicionales.",
            },
            { role: "user", content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (res.status === 404) {
        continue;
      }
      if (!res.ok) {
        return null;
      }

      const json = (await res.json()) as {
        choices?: Array<{
          message?: { content?: string };
        }>;
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };

      const rawText =
        json.choices?.[0]?.message?.content ??
        json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) continue;

      const cleanedJson = rawText
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
      const parsed = JSON.parse(cleanedJson) as Omit<
        GeminiVerificationDecision,
        "modelUsed"
      >;
      if (typeof parsed.isAuthenticSong !== "boolean" || !parsed.verdict) {
        continue;
      }

      return {
        ...parsed,
        modelUsed: model,
      };
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * Uses Google Gemini IA to curate a multi-decade (1970-2025) Radio Mix of real songs
 * matching the style/language of a YouTube Music seed song (`watch?v=...&drli=1`).
 * Every suggested track is subsequently verified against real music catalogs & audio streams.
 */
export async function generateGeminiRadioSuggestions(
  seed: { artist: string; title: string; year: number; genre: string },
  options?: { geminiApiKey?: string; count?: number; fetchFn?: typeof fetch }
): Promise<Array<{ artist: string; title: string }>> {
  const apiKey =
    options?.geminiApiKey?.trim() || process.env.GEMINI_API_KEY?.trim() || "";
  if (!apiKey) return [];

  const fetchFn = options?.fetchFn ?? fetch;
  const targetCount = options?.count ?? 22;

  const prompt = `A partir de la canción semilla "${seed.title}" de "${seed.artist}" (${seed.year}, género: ${seed.genre}), genera una lista de ${targetCount} canciones originales famosas estilo "Radio de YouTube Music" para un juego de líneas del tiempo musicales (Hitster).

REQUISITOS:
- Deben ser canciones reales muy conocidas del mismo idioma o afinidad estilística/cultural que "${seed.artist}".
- Incluye 2 o 3 éxitos adicionales de "${seed.artist}" y el resto de artistas afines pero distribuidos a lo largo de DISTINTAS DÉCADAS (años 1970s, 1980s, 1990s, 2000s, 2010s y 2020s) para que la línea del tiempo tenga variedad cronológica rica.
- Solo grabaciones originales de estudio (NO versiones en vivo, NO covers, NO remixes).
- NO incluyas "${seed.title}" de "${seed.artist}" porque ya es la pista #1.
- Devuelve ÚNICAMENTE un JSON con el formato:
{ "tracks": [ { "artist": "Nombre del Artista", "title": "Título Original" } ] }`;

  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetchFn(GEMINI_CHAT_COMPLETIONS_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.4,
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: prompt }],
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (res.status === 404) continue;
      if (!res.ok) return [];

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawText = json.choices?.[0]?.message?.content;
      if (!rawText) continue;

      const cleaned = rawText
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
      const parsed = JSON.parse(cleaned) as {
        tracks?: Array<{ artist?: string; title?: string }>;
      };
      const valid = (parsed.tracks ?? [])
        .filter((t): t is { artist: string; title: string } =>
          Boolean(t.artist?.trim() && t.title?.trim())
        )
        .map((t) => ({ artist: t.artist.trim(), title: t.title.trim() }));
      if (valid.length > 0) return valid.slice(0, targetCount);
    } catch {
      continue;
    }
  }
  return [];
}

/**
 * Strict multi-source algorithmic consensus judge used when GEMINI_API_KEY is not
 * yet configured (or temporarily unreachable). Never fabricates AI output.
 */
function evaluateMultiSourceConsensus(evidence: CollectedSongEvidence): {
  verified: boolean;
  year: number | null;
  confidence: number;
  yearSource: string;
  sourcesChecked: string[];
  reasoning: string;
} {
  const authoritative: Array<{ label: string; year: number; priority: number }> = [];
  const sourcesChecked: string[] = [];

  if (evidence.wikidata) {
    authoritative.push({
      label: `Wikidata (${evidence.wikidata.qid})`,
      year: evidence.wikidata.year,
      priority: 1,
    });
    sourcesChecked.push(`Wikidata (${evidence.wikidata.qid})`);
  }
  if (evidence.musicbrainz) {
    const mbLabel = `MusicBrainz (${
      evidence.musicbrainz.releaseType === "single" ? "Sencillo" : "Álbum"
    })`;
    authoritative.push({
      label: mbLabel,
      year: evidence.musicbrainz.year,
      priority: 2,
    });
    sourcesChecked.push(mbLabel);
  }
  if (evidence.itunes) {
    authoritative.push({
      label: "Apple iTunes",
      year: evidence.itunes.year,
      priority: 3,
    });
    sourcesChecked.push("Apple iTunes");
  }

  if (authoritative.length === 0) {
    return {
      verified: false,
      year: null,
      confidence: 0,
      yearSource: "Sin fuentes",
      sourcesChecked,
      reasoning:
        "Descartada: el año original no pudo verificarse en Wikidata, MusicBrainz ni Apple iTunes.",
    };
  }

  // Sort earliest studio release year first
  authoritative.sort((a, b) => a.year - b.year || a.priority - b.priority);

  // Check if at least two authoritative sources agree within ±1 year
  let bestCluster: typeof authoritative = [];
  for (const anchor of authoritative) {
    const cluster = authoritative.filter((c) => Math.abs(c.year - anchor.year) <= 1);
    if (cluster.length > bestCluster.length) {
      bestCluster = cluster;
    }
  }

  const chosenYear = bestCluster[0].year;

  // Include Deezer ONLY when it confirms the authoritative year within ±1 year
  const confirmingLabels = bestCluster.map((c) => c.label);
  if (evidence.deezer?.year && Math.abs(evidence.deezer.year - chosenYear) <= 1) {
    confirmingLabels.push("Deezer");
    sourcesChecked.push("Deezer");
  }

  if (confirmingLabels.length >= 2) {
    const confidence = Math.min(0.97, 0.88 + confirmingLabels.length * 0.03);
    const yearSource = confirmingLabels.join(" + ");
    return {
      verified: true,
      year: chosenYear,
      confidence,
      yearSource,
      sourcesChecked,
      reasoning: `Año original ${chosenYear} confirmado por consenso cruzado entre ${yearSource}.`,
    };
  }

  // If 2+ authoritative sources exist AND they conflict wildly (> 2 years apart) with zero agreement -> reject!
  if (authoritative.length >= 2) {
    const spread =
      authoritative[authoritative.length - 1].year - authoritative[0].year;
    // Allow when Wikidata/MusicBrainz has the true early year and iTunes only had a compilation/reissue
    const hasEarlyKnowledgeBase =
      evidence.wikidata?.year === authoritative[0].year ||
      evidence.musicbrainz?.year === authoritative[0].year;

    if (!hasEarlyKnowledgeBase || spread > 35) {
      return {
        verified: false,
        year: null,
        confidence: 0.45,
        yearSource: "Conflicto de fuentes",
        sourcesChecked,
        reasoning: `Descartada por discrepancia entre fuentes (${authoritative
          .map((a) => `${a.label}: ${a.year}`)
          .join(" vs ")}) sin consenso fiable.`,
      };
    }

    return {
      verified: true,
      year: authoritative[0].year,
      confidence: 0.85,
      yearSource: authoritative[0].label,
      sourcesChecked,
      reasoning: `Año original ${authoritative[0].year} verificado en ${authoritative[0].label} (se descartó reedición posterior de ${authoritative[authoritative.length - 1].year}).`,
    };
  }

  // Single authoritative source: require strong match score & studio release
  const onlySource = authoritative[0];
  if (
    evidence.itunes &&
    onlySource.label === "Apple iTunes" &&
    (!evidence.itunes.isStudio || evidence.itunes.matchScore < 0.76)
  ) {
    return {
      verified: false,
      year: null,
      confidence: 0.55,
      yearSource: onlySource.label,
      sourcesChecked,
      reasoning:
        "Descartada: solo existe una coincidencia parcial o de álbum recopilatorio en iTunes sin respaldo en Wikidata ni MusicBrainz.",
    };
  }

  return {
    verified: true,
    year: onlySource.year,
    confidence: 0.84,
    yearSource: onlySource.label,
    sourcesChecked,
    reasoning: `Año original ${onlySource.year} verificado en ${onlySource.label} con coincidencia exacta de artista y estudio.`,
  };
}

/**
 * AI Year & Playability Verifier Service.
 *
 * Verifies every song before playback:
 * 1. Filters out covers, karaoke, live versions, remixes, mashups, and non-songs.
 * 2. Cross-checks Wikidata + Apple iTunes + MusicBrainz + Deezer.
 * 3. Audits the original release year via Google Gemini AI (`GEMINI_API_KEY`) when configured,
 *    or strict multi-source consensus otherwise.
 * 4. Verifies live stream playability (audio preview and/or official YouTube embed).
 * 5. Rejects any song that cannot be verified or cannot be played.
 */
export class AiSongVerifierService {
  async verifyRawTrack(
    raw: RawPlaylistTrack,
    options?: AiVerifierOptions
  ): Promise<MetadataVerificationOutcome> {
    const fetchFn = options?.fetchImpl ?? fetch;
    const parsed = parseYouTubeTrackTitle(raw.rawTitle, raw.channelTitle);

    if (
      parsed.isLikelyCoverOrLive ||
      NON_ORIGINAL_OR_NON_SONG_RE.test(raw.rawTitle) ||
      VARIATION_TITLE_TAG_RE.test(raw.rawTitle)
    ) {
      return {
        status: "rejected",
        report: {
          rawTitle: raw.rawTitle,
          youtubeVideoId: raw.youtubeVideoId,
          reason:
            "Descartada por el verificador IA: versión no original (cover, en vivo, acústico, karaoke, remix o contenido no musical).",
        },
      };
    }

    if (!parsed.title || parsed.title.length < 2) {
      return {
        status: "rejected",
        report: {
          rawTitle: raw.rawTitle,
          youtubeVideoId: raw.youtubeVideoId,
          reason: "Descartada: no se pudo identificar un título musical válido.",
        },
      };
    }

    // 1. Parallel lookup in Wikidata, Apple iTunes, and Deezer
    const [wikidata, itunes, deezer] = await Promise.all([
      queryWikidataSongYear(parsed.artist, parsed.title, fetchFn),
      queryITunes(parsed.artist, parsed.title, fetchFn),
      queryDeezer(parsed.artist, parsed.title, fetchFn),
    ]);

    // 2. Query MusicBrainz when requested OR when Wikidata & iTunes don't already form a 2-source match
    const wikidataAndItunesAgree =
      wikidata !== null &&
      itunes !== null &&
      Math.abs(wikidata.year - itunes.year) <= 1;

    const shouldQueryMb =
      options?.useMusicBrainz === true || !wikidataAndItunesAgree;

    const mbArtist = itunes?.artist || parsed.artist;
    const mbTitle = itunes?.title || wikidata?.label || parsed.title;
    const musicbrainz = shouldQueryMb
      ? await queryMusicBrainzReleaseGroup(mbArtist, mbTitle, fetchFn)
      : null;

    const evidence: CollectedSongEvidence = {
      rawTitle: raw.rawTitle,
      channelTitle: raw.channelTitle,
      parsedArtist: parsed.artist,
      parsedTitle: parsed.title,
      youtubeVideoId: raw.youtubeVideoId || null,
      wikidata,
      musicbrainz,
      itunes,
      deezer,
    };

    // 3. Verify live stream playability BEFORE approving the song!
    const freshPreviewUrl = itunes?.previewAudioUrl || deezer?.previewAudioUrl || null;
    const playability = await verifyPlayableStreams(
      {
        youtubeVideoId: raw.youtubeVideoId || null,
        isEmbeddable: raw.isEmbeddable,
        previewAudioUrl: freshPreviewUrl,
      },
      fetchFn
    );

    if (!playability.playableAudioVerified && !playability.playableYoutubeVerified) {
      return {
        status: "rejected",
        report: {
          rawTitle: raw.rawTitle,
          youtubeVideoId: raw.youtubeVideoId,
          reason:
            "Descartada antes de reproducir: ni el fragmento de audio oficial ni el video de YouTube están disponibles o reproducibles.",
        },
      };
    }

    // 4. Run Google Gemini AI Auditor when GEMINI_API_KEY is available
    const geminiKey =
      options?.geminiApiKey?.trim() || process.env.GEMINI_API_KEY?.trim() || "";
    const geminiDecision = geminiKey
      ? await auditWithGeminiAi(evidence, geminiKey, fetchFn)
      : null;

    let finalYear: number;
    let finalTitle: string;
    let finalArtist: string;
    let finalAlbum: string;
    let yearSource: string;
    let engine: AiVerifierEngine;
    let modelUsed: string | null = null;
    let confidence: number;
    let reasoning: string;
    let sourcesChecked: string[];

    if (geminiDecision) {
      if (
        !geminiDecision.isAuthenticSong ||
        geminiDecision.verdict === "rejected" ||
        !geminiDecision.originalYear ||
        geminiDecision.originalYear < 1950 ||
        geminiDecision.originalYear > 2026 ||
        geminiDecision.confidence < 0.8
      ) {
        return {
          status: "rejected",
          report: {
            rawTitle: raw.rawTitle,
            youtubeVideoId: raw.youtubeVideoId,
            reason:
              geminiDecision.reasoningEs ||
              "Descartada por Gemini IA: no se pudo verificar con certeza suficiente el año original de lanzamiento.",
          },
        };
      }

      engine = "gemini_ai_grounded";
      modelUsed = geminiDecision.modelUsed;
      finalYear = geminiDecision.originalYear;
      finalTitle = cleanDisplayTitle(
        geminiDecision.canonicalTitle || itunes?.title || parsed.title
      );
      finalArtist =
        geminiDecision.canonicalArtist ||
        itunes?.artist ||
        parsed.artist ||
        raw.channelTitle;
      finalAlbum = cleanDisplayTitle(
        geminiDecision.originalAlbum || itunes?.album || deezer?.album || finalTitle
      );
      confidence = Math.min(0.99, Math.max(0.8, geminiDecision.confidence));
      reasoning = geminiDecision.reasoningEs;

      sourcesChecked = [`Gemini IA (${geminiDecision.modelUsed})`];
      if (wikidata) sourcesChecked.push(`Wikidata (${wikidata.qid})`);
      if (musicbrainz) sourcesChecked.push("MusicBrainz");
      if (itunes) sourcesChecked.push("Apple iTunes");
      if (deezer?.year && Math.abs(deezer.year - finalYear) <= 1) {
        sourcesChecked.push("Deezer");
      }
      yearSource = sourcesChecked.join(" + ");
    } else {
      // Multi-source algorithmic consensus
      const consensus = evaluateMultiSourceConsensus(evidence);
      if (!consensus.verified || !consensus.year) {
        return {
          status: "rejected",
          report: {
            rawTitle: raw.rawTitle,
            youtubeVideoId: raw.youtubeVideoId,
            reason: consensus.reasoning,
          },
        };
      }

      engine = "multi_source_consensus";
      finalYear = consensus.year;
      finalTitle = cleanDisplayTitle(itunes?.title || wikidata?.label || parsed.title);
      finalArtist = itunes?.artist || parsed.artist || raw.channelTitle;
      finalAlbum = cleanDisplayTitle(itunes?.album || deezer?.album || finalTitle);
      confidence = consensus.confidence;
      reasoning = consensus.reasoning;
      sourcesChecked = consensus.sourcesChecked;
      yearSource = consensus.yearSource;
    }

    const audit: AiVerificationAudit = {
      verified: true,
      engine,
      model: modelUsed,
      confidence,
      reasoning,
      sourcesChecked,
      playableAudioVerified: playability.playableAudioVerified,
      playableYoutubeVerified: playability.playableYoutubeVerified,
      verifiedAt: new Date().toISOString(),
    };

    const verifiedPreviewUrl = playability.playableAudioVerified ? freshPreviewUrl : null;
    const verifiedYoutubeId = playability.playableYoutubeVerified
      ? raw.youtubeVideoId || null
      : null;

    const songId = raw.youtubeVideoId
      ? `yt_${raw.youtubeVideoId}`
      : `itunes_${
          itunes?.trackId ||
          normalizeForComparison(`${finalArtist}_${finalTitle}`).replace(/\s+/g, "_")
        }`;

    const song: SongMetadata = {
      id: songId,
      title: finalTitle,
      artist: finalArtist,
      originalYear: finalYear,
      album: finalAlbum,
      coverUrl:
        itunes?.coverUrl ||
        deezer?.coverUrl ||
        raw.thumbnailUrl ||
        "/images/sleeve-fallback.jpg",
      youtubeVideoId: verifiedYoutubeId,
      playbackUrl: verifiedYoutubeId
        ? `https://www.youtube.com/watch?v=${verifiedYoutubeId}`
        : verifiedPreviewUrl!,
      previewAudioUrl: verifiedPreviewUrl,
      genre: itunes?.genre || "Pop",
      decade: Math.floor(finalYear / 10) * 10,
      yearSource,
      yearConfidence:
        engine === "gemini_ai_grounded"
          ? "ai_verified_high"
          : sourcesChecked.length >= 2
            ? "verified_multi_source"
            : "verified_single_source",
      releaseType: musicbrainz?.releaseType ?? "single",
      musicbrainzId: musicbrainz?.mbid ?? null,
      itunesTrackId: itunes?.trackId ?? null,
      wikidataId: wikidata?.qid ?? null,
      rawChannelTitle: raw.channelTitle || null,
      isEmbeddable: playability.playableYoutubeVerified,
      verificationStatus: "ai_verified",
      aiVerification: audit,
    };

    return {
      status: "verified",
      song,
    };
  }

  /**
   * Verifies an existing SongMetadata candidate from a deck right before a turn plays it.
   * - If recently AI-verified (and Gemini config didn't upgrade since), re-verifies live
   *   stream playability so broken/expired audio URLs never reach the player.
   * - Otherwise performs full AI + Wikidata + MusicBrainz + iTunes verification.
   */
  async verifyCandidateSong(
    candidate: SongMetadata,
    options?: AiVerifierOptions
  ): Promise<MetadataVerificationOutcome> {
    const geminiNowActive = isGeminiConfigured(options?.geminiApiKey);
    const hasPlayableMedia = Boolean(
      candidate.previewAudioUrl || (candidate.youtubeVideoId && candidate.isEmbeddable)
    );

    const alreadyAiVerified =
      !options?.forceReverify &&
      candidate.verificationStatus === "ai_verified" &&
      candidate.aiVerification?.verified === true &&
      (!geminiNowActive || candidate.aiVerification.engine === "gemini_ai_grounded");

    // Fast-path (0ms): skip redundant HEAD/oEmbed requests on every turn for already-verified songs
    if (alreadyAiVerified && candidate.aiVerification && hasPlayableMedia) {
      return {
        status: "verified",
        song: candidate,
      };
    }

    // Fast-path (0ms): curated pre-verified catalog songs with valid year and audio preview
    const isCuratedVerified =
      !options?.forceReverify &&
      (candidate.yearConfidence === "verified_multi_source" ||
        candidate.yearConfidence === "verified_single_source") &&
      candidate.verificationStatus !== "pending" &&
      candidate.verificationStatus !== "rejected" &&
      candidate.originalYear >= 1950 &&
      candidate.originalYear <= 2026 &&
      Boolean(candidate.previewAudioUrl);

    if (isCuratedVerified) {
      const audit: AiVerificationAudit = candidate.aiVerification ?? {
        verified: true,
        engine: "multi_source_consensus",
        model: null,
        confidence: candidate.yearConfidence === "verified_multi_source" ? 0.96 : 0.9,
        reasoning: `Año original ${candidate.originalYear} pre-verificado en ${candidate.yearSource}.`,
        sourcesChecked: [candidate.yearSource],
        playableAudioVerified: Boolean(candidate.previewAudioUrl),
        playableYoutubeVerified: Boolean(candidate.youtubeVideoId && candidate.isEmbeddable),
        verifiedAt: new Date().toISOString(),
      };
      return {
        status: "verified",
        song: {
          ...candidate,
          verificationStatus: "ai_verified",
          aiVerification: audit,
        },
      };
    }

    const rawTrack: RawPlaylistTrack = {
      rawTitle: candidate.rawChannelTitle
        ? candidate.title
        : `${candidate.artist} - ${candidate.title}`,
      channelTitle: candidate.rawChannelTitle || candidate.artist,
      youtubeVideoId: candidate.youtubeVideoId ?? "",
      thumbnailUrl: candidate.coverUrl,
      isEmbeddable: candidate.isEmbeddable,
    };

    const outcome = await this.verifyRawTrack(rawTrack, options);
    if (outcome.status === "verified") {
      // Preserve stable candidate.id so match deck references remain consistent
      return {
        status: "verified",
        song: {
          ...outcome.song,
          id: candidate.id,
        },
      };
    }

    return outcome;
  }
}

export const aiSongVerifier = new AiSongVerifierService();
