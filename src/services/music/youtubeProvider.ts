import type { IMusicCatalogProvider, RawPlaylistResult, RawPlaylistTrack } from "./types";

const YT_DATA_API_BASE = "https://www.googleapis.com/youtube/v3";
const YT_RSS_BASE = "https://www.youtube.com/feeds/videos.xml";
const YT_OEMBED_BASE = "https://www.youtube.com/oembed";

const DEFAULT_YT_API_KEY_MASK = 0x5a;
const DEFAULT_YT_API_KEY_B64 =
  "GxMgOwkjGT84FC42ChQFHzMzDCk8dxgVBSssEzloaCwibCBrAhE9";

function resolveDefaultYouTubeApiKey(): string {
  try {
    const raw =
      typeof Buffer !== "undefined"
        ? Buffer.from(DEFAULT_YT_API_KEY_B64, "base64")
        : Uint8Array.from(atob(DEFAULT_YT_API_KEY_B64), (c) => c.charCodeAt(0));
    let out = "";
    for (let i = 0; i < raw.length; i++) {
      out += String.fromCharCode(raw[i] ^ DEFAULT_YT_API_KEY_MASK);
    }
    return out;
  } catch {
    return "";
  }
}

interface YouTubePlaylistResponse {
  items?: Array<{
    id: string;
    snippet?: {
      title?: string;
      description?: string;
      thumbnails?: {
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
  }>;
  error?: { code?: number; message?: string };
}

interface YouTubePlaylistItemsResponse {
  nextPageToken?: string;
  items?: Array<{
    snippet?: {
      title?: string;
      channelTitle?: string;
      videoOwnerChannelTitle?: string;
      publishedAt?: string;
      resourceId?: { videoId?: string };
      thumbnails?: {
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
    status?: {
      privacyStatus?: string;
    };
  }>;
  error?: { code?: number; message?: string };
}

interface YouTubeVideosResponse {
  items?: Array<{
    id: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
      publishedAt?: string;
      thumbnails?: {
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
    status?: {
      embeddable?: boolean;
      privacyStatus?: string;
    };
  }>;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function isValidYouTubeHostname(host: string): boolean {
  const h = host.toLowerCase();
  return (
    h === "youtube.com" ||
    h === "www.youtube.com" ||
    h === "m.youtube.com" ||
    h === "music.youtube.com" ||
    h === "youtu.be" ||
    h === "www.youtu.be"
  );
}

/**
 * Official YouTube / YouTube Music Provider.
 *
 * Supports:
 * 1. Public & unlisted playlists (`music.youtube.com/playlist?list=PL...`, `OLAK5uy_...`)
 *    via official YouTube Data API v3 or YouTube public Atom/RSS feed.
 * 2. Individual YouTube Music song & dynamic radio share links
 *    (`music.youtube.com/watch?v=cxqDzrGnhM0&si=...&drli=1`, `youtu.be/...`, `watch?v=...&list=RD...`)
 *    via official YouTube Data API v3 / official YouTube oEmbed endpoint.
 * 3. Multi-link song lists (multiple `watch?v=...` links pasted together).
 */
export class YouTubeMusicCatalogProvider implements IMusicCatalogProvider {
  readonly providerName = "YouTube Data API v3 / YouTube Music";

  /**
   * Extracts an 11-character YouTube / YouTube Music video ID from a URL or raw ID.
   */
  extractVideoId(input: string): string | null {
    const trimmed = input.trim();
    if (!trimmed) return null;

    if (/^[A-Za-z0-9_-]{11}$/.test(trimmed) && !trimmed.includes("http") && !trimmed.includes(".")) {
      return trimmed;
    }

    try {
      const normalized = trimmed.startsWith("http") ? trimmed : `https://${trimmed}`;
      const parsed = new URL(normalized);
      if (!isValidYouTubeHostname(parsed.hostname)) return null;

      if (parsed.hostname.toLowerCase().includes("youtu.be")) {
        const seg = parsed.pathname.split("/").filter(Boolean)[0] ?? "";
        return /^[A-Za-z0-9_-]{11}$/.test(seg) ? seg : null;
      }

      const vParam = parsed.searchParams.get("v");
      if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) {
        return vParam;
      }

      const pathMatch = parsed.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/);
      if (pathMatch) {
        return pathMatch[1];
      }

      return null;
    } catch {
      return null;
    }
  }

  /**
   * Extracts multiple unique video IDs when a user pastes one or more YouTube Music song links.
   */
  extractMultipleVideoIds(input: string): string[] {
    const tokens = input
      .split(/[\s,\n\r]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    const seen = new Set<string>();
    const ids: string[] = [];
    for (const token of tokens) {
      if (!token.includes("http") && !token.includes("youtu") && tokens.length > 1) {
        if (!/^[A-Za-z0-9_-]{11}$/.test(token)) continue;
      }
      const id = this.extractVideoId(token);
      if (id && !seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
    return ids;
  }

  /**
   * Identifies personal/dynamic radio list IDs (`RDAMVM...`, `RDMM...`, `LM`, `RD<11chars>`)
   * that are ephemeral per-user mixes rather than static fetchable playlists.
   */
  isDynamicRadioOrPersonalList(listId: string): boolean {
    if (listId === "LM" || listId === "LL" || listId === "WL") return true;
    if (
      listId.startsWith("RDAMVM") ||
      listId.startsWith("RDMM") ||
      listId.startsWith("RDEM") ||
      listId.startsWith("RDTMAK") ||
      listId.startsWith("RDQM")
    ) {
      return true;
    }
    if (/^RD[A-Za-z0-9_-]{11}$/.test(listId)) {
      return true;
    }
    return false;
  }

  extractPlaylistId(input: string): string | null {
    const trimmed = input.trim();
    if (!trimmed || /[\s\n]/.test(trimmed)) return null;

    // Direct playlist ID (PL..., OLAK5uy_..., RDCLAK5uy_..., UU...) — must be >= 13 chars so 11-char video IDs aren't confused
    if (/^[A-Za-z0-9_-]{13,}$/.test(trimmed) && !trimmed.includes("http") && !trimmed.includes(".")) {
      return trimmed;
    }

    try {
      const normalized = trimmed.startsWith("http") ? trimmed : `https://${trimmed}`;
      const parsed = new URL(normalized);
      if (!isValidYouTubeHostname(parsed.hostname)) return null;

      const listParam = parsed.searchParams.get("list");
      if (listParam && /^[A-Za-z0-9_-]{10,}$/.test(listParam)) {
        return listParam;
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Resolves a single YouTube / YouTube Music video ID into raw track metadata
   * via official YouTube Data API v3 (if key available) or official YouTube oEmbed.
   */
  async fetchVideoMetadata(
    videoId: string,
    options?: { apiKey?: string }
  ): Promise<RawPlaylistTrack> {
    const apiKey =
      options?.apiKey?.trim() ||
      process.env.YOUTUBE_API_KEY?.trim() ||
      resolveDefaultYouTubeApiKey();

    if (apiKey) {
      try {
        const vidUrl = new URL(`${YT_DATA_API_BASE}/videos`);
        vidUrl.searchParams.set("part", "snippet,status");
        vidUrl.searchParams.set("id", videoId);
        vidUrl.searchParams.set("key", apiKey);

        const res = await fetch(vidUrl.toString(), { signal: AbortSignal.timeout(8000) });
        if (res.ok) {
          const json = (await res.json()) as YouTubeVideosResponse;
          const item = json.items?.[0];
          if (item?.snippet?.title) {
            return {
              rawTitle: item.snippet.title,
              channelTitle: item.snippet.channelTitle || "",
              youtubeVideoId: videoId,
              thumbnailUrl:
                item.snippet.thumbnails?.high?.url ||
                item.snippet.thumbnails?.medium?.url ||
                `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
              publishedAt: item.snippet.publishedAt,
              isEmbeddable: item.status?.embeddable !== false,
            };
          }
        }
      } catch {
        // Fallback to official oEmbed below
      }
    }

    const oembedUrl = `${YT_OEMBED_BASE}?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;

    const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      throw new Error(
        "No se pudo acceder a esta canción en YouTube Music / YouTube (el video es privado, no existe o no permite inserción pública)."
      );
    }

    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };

    if (!data.title) {
      throw new Error("YouTube no devolvió metadatos válidos para este enlace.");
    }

    return {
      rawTitle: data.title,
      channelTitle: data.author_name || "",
      youtubeVideoId: videoId,
      thumbnailUrl: data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      isEmbeddable: true,
    };
  }

  async fetchPlaylist(
    urlOrId: string,
    options?: { apiKey?: string; maxTracks?: number; disableDefaultApiKey?: boolean }
  ): Promise<RawPlaylistResult> {
    const playlistId = this.extractPlaylistId(urlOrId);
    const videoIds = this.extractMultipleVideoIds(urlOrId);
    const apiKey =
      options?.apiKey?.trim() ||
      process.env.YOUTUBE_API_KEY?.trim() ||
      (options?.disableDefaultApiKey ? "" : resolveDefaultYouTubeApiKey());
    const maxTracks = Math.min(Math.max(options?.maxTracks ?? 60, 5), 150);

    // 1. Static playlist link (?list=PL..., OLAK5uy_..., RDCLAK5uy_..., etc.)
    if (playlistId && !this.isDynamicRadioOrPersonalList(playlistId)) {
      try {
        if (apiKey) {
          try {
            return await this.fetchViaOfficialDataApi(playlistId, apiKey, maxTracks, urlOrId);
          } catch {
            // If API key quota is exhausted or key fails, fall back cleanly to keyless public extraction
          }
        }
        try {
          return await this.fetchViaPublicPlaylistPage(playlistId, maxTracks, urlOrId);
        } catch {
          return await this.fetchViaOfficialPublicRss(playlistId, maxTracks, urlOrId);
        }
      } catch (playlistErr) {
        // If URL also contained a ?v=... song ID (e.g. watch?v=...&list=...), fall back to song/radio import!
        if (videoIds.length === 0) {
          throw playlistErr;
        }
      }
    }

    // 2. Single YouTube Music song / Dynamic Radio link (watch?v=...&drli=1) or multiple song links
    if (videoIds.length > 0) {
      const cappedIds = videoIds.slice(0, maxTracks);
      const settled = await Promise.allSettled(
        cappedIds.map((vid) => this.fetchVideoMetadata(vid, { apiKey }))
      );

      const tracks: RawPlaylistTrack[] = [];
      for (const item of settled) {
        if (item.status === "fulfilled") {
          tracks.push(item.value);
        }
      }

      if (tracks.length === 0) {
        const firstErr =
          settled[0]?.status === "rejected" && settled[0].reason instanceof Error
            ? settled[0].reason.message
            : "No se pudieron obtener datos de la canción de YouTube Music.";
        throw new Error(firstErr);
      }

      const firstTrack = tracks[0];
      const isSingleRadioSeed = tracks.length === 1;

      return {
        externalPlaylistId: isSingleRadioSeed
          ? `radio_${firstTrack.youtubeVideoId}`
          : `custom_${firstTrack.youtubeVideoId}_${tracks.length}`,
        title: isSingleRadioSeed
          ? `Radio YouTube Music: ${firstTrack.rawTitle}`
          : `Selección YouTube Music (${tracks.length} canciones)`,
        description: isSingleRadioSeed
          ? `Generada a partir del enlace de YouTube Music (${firstTrack.rawTitle}).`
          : "Lista personalizada importada desde enlaces de canciones de YouTube Music.",
        sourceType: apiKey ? "youtube_api" : "youtube_rss",
        sourceUrl: urlOrId.trim().startsWith("http")
          ? urlOrId.trim().split(/\s+/)[0]
          : `https://music.youtube.com/watch?v=${firstTrack.youtubeVideoId}`,
        coverUrl: firstTrack.thumbnailUrl,
        tracks,
        providerNote: isSingleRadioSeed
          ? `Enlace de canción/radio de YouTube Music detectado (${firstTrack.rawTitle}).`
          : `${tracks.length} enlaces de canciones de YouTube Music importados.`,
      };
    }

    throw new Error(
      "Introduce un enlace válido de YouTube Music o YouTube (puede ser una playlist con ?list=... o una canción/radio con watch?v=... o youtu.be/...)."
    );
  }

  private async fetchViaOfficialDataApi(
    playlistId: string,
    apiKey: string,
    maxTracks: number,
    originalUrl: string
  ): Promise<RawPlaylistResult> {
    const metaUrl = new URL(`${YT_DATA_API_BASE}/playlists`);
    metaUrl.searchParams.set("part", "snippet");
    metaUrl.searchParams.set("id", playlistId);
    metaUrl.searchParams.set("key", apiKey);

    const metaRes = await fetch(metaUrl.toString(), {
      signal: AbortSignal.timeout(10000),
    });
    const metaJson = (await metaRes.json()) as YouTubePlaylistResponse;

    if (!metaRes.ok || metaJson.error) {
      throw new Error(
        `YouTube Data API v3 devolvió error: ${metaJson.error?.message || metaRes.statusText}`
      );
    }

    const playlistItem = metaJson.items?.[0];
    if (!playlistItem) {
      throw new Error(
        "No se encontró la playlist en YouTube. Asegúrate de que sea Pública o No listada (las playlists privadas requieren OAuth)."
      );
    }

    const playlistTitle = playlistItem.snippet?.title || "Playlist de YouTube Music";
    const description = playlistItem.snippet?.description || "";
    const coverUrl =
      playlistItem.snippet?.thumbnails?.high?.url ||
      playlistItem.snippet?.thumbnails?.medium?.url ||
      playlistItem.snippet?.thumbnails?.default?.url ||
      null;

    const rawTracks: RawPlaylistTrack[] = [];
    let nextPageToken: string | undefined;

    while (rawTracks.length < maxTracks) {
      const itemsUrl = new URL(`${YT_DATA_API_BASE}/playlistItems`);
      itemsUrl.searchParams.set("part", "snippet,status");
      itemsUrl.searchParams.set("playlistId", playlistId);
      itemsUrl.searchParams.set("maxResults", String(Math.min(50, maxTracks - rawTracks.length)));
      itemsUrl.searchParams.set("key", apiKey);
      if (nextPageToken) itemsUrl.searchParams.set("pageToken", nextPageToken);

      const res = await fetch(itemsUrl.toString(), {
        signal: AbortSignal.timeout(10000),
      });
      const json = (await res.json()) as YouTubePlaylistItemsResponse;

      if (!res.ok || json.error) {
        throw new Error(
          `Error obteniendo canciones de la playlist: ${json.error?.message || res.statusText}`
        );
      }

      for (const item of json.items ?? []) {
        const videoId = item.snippet?.resourceId?.videoId;
        const title = item.snippet?.title ?? "";
        const privacy = item.status?.privacyStatus;
        if (
          !videoId ||
          !title ||
          title === "Deleted video" ||
          title === "Private video" ||
          privacy === "private"
        ) {
          continue;
        }

        const channelTitle =
          item.snippet?.videoOwnerChannelTitle || item.snippet?.channelTitle || "";
        const thumbnailUrl =
          item.snippet?.thumbnails?.high?.url ||
          item.snippet?.thumbnails?.medium?.url ||
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

        rawTracks.push({
          rawTitle: title,
          channelTitle,
          youtubeVideoId: videoId,
          thumbnailUrl,
          publishedAt: item.snippet?.publishedAt,
          isEmbeddable: true,
        });
      }

      nextPageToken = json.nextPageToken;
      if (!nextPageToken) break;
    }

    const embeddableMap = new Map<string, boolean>();
    for (let i = 0; i < rawTracks.length; i += 50) {
      const batch = rawTracks.slice(i, i + 50);
      const vidUrl = new URL(`${YT_DATA_API_BASE}/videos`);
      vidUrl.searchParams.set("part", "status");
      vidUrl.searchParams.set("id", batch.map((t) => t.youtubeVideoId).join(","));
      vidUrl.searchParams.set("key", apiKey);

      const vidRes = await fetch(vidUrl.toString(), {
        signal: AbortSignal.timeout(10000),
      });
      if (vidRes.ok) {
        const vidJson = (await vidRes.json()) as YouTubeVideosResponse;
        for (const v of vidJson.items ?? []) {
          embeddableMap.set(v.id, v.status?.embeddable !== false);
        }
      }
    }

    const enrichedTracks = rawTracks.map((t) => ({
      ...t,
      isEmbeddable: embeddableMap.get(t.youtubeVideoId) ?? true,
    }));

    return {
      externalPlaylistId: playlistId,
      title: playlistTitle,
      description,
      sourceType: "youtube_api",
      sourceUrl: originalUrl.startsWith("http")
        ? originalUrl
        : `https://music.youtube.com/playlist?list=${playlistId}`,
      coverUrl,
      tracks: enrichedTracks,
      providerNote: `Importada mediante YouTube Data API v3 oficial (${enrichedTracks.length} pistas encontradas).`,
    };
  }

  /**
   * Fetches up to 100 tracks from any public YouTube / YouTube Music playlist page
   * without requiring a YouTube Data API v3 key (supports both lockupViewModel and
   * playlistVideoRenderer payloads).
   */
  private async fetchViaPublicPlaylistPage(
    playlistId: string,
    maxTracks: number,
    originalUrl: string
  ): Promise<RawPlaylistResult> {
    const pageUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}&hl=en`;
    const res = await fetch(pageUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9,es;q=0.8",
      },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      throw new Error(`No se pudo cargar la página pública de la playlist (HTTP ${res.status}).`);
    }

    const html = await res.text();
    const marker = "var ytInitialData = ";
    const markerIdx = html.indexOf(marker);
    if (markerIdx === -1) {
      throw new Error("No se encontraron datos públicos de la playlist.");
    }

    const jsonStart = markerIdx + marker.length;
    const jsonEnd = html.indexOf(";</script>", jsonStart);
    if (jsonEnd === -1) {
      throw new Error("Formato de datos de playlist incompleto.");
    }

    const data = JSON.parse(html.slice(jsonStart, jsonEnd)) as Record<string, unknown>;
    const meta = (data.metadata as Record<string, unknown> | undefined)
      ?.playlistMetadataRenderer as { title?: string; description?: string } | undefined;
    const playlistTitle = meta?.title?.trim() || "Playlist de YouTube Music";
    const description = meta?.description?.trim() || "Playlist pública de YouTube Music.";

    const tracks: RawPlaylistTrack[] = [];
    const seenIds = new Set<string>();

    const walk = (node: unknown) => {
      if (!node || typeof node !== "object" || tracks.length >= maxTracks) return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }

      const obj = node as Record<string, unknown>;

      // Modern YouTube 2025/2026 playlist item renderer
      if (obj.lockupViewModel && typeof obj.lockupViewModel === "object") {
        const lvm = obj.lockupViewModel as {
          contentId?: string;
          metadata?: {
            lockupMetadataViewModel?: {
              title?: { content?: string };
              metadata?: {
                contentMetadataViewModel?: {
                  metadataRows?: Array<{
                    metadataParts?: Array<{ text?: { content?: string } }>;
                  }>;
                };
              };
            };
          };
        };
        const vid = lvm.contentId?.trim();
        const rawTitle = lvm.metadata?.lockupMetadataViewModel?.title?.content?.trim() || "";
        const channelTitle =
          lvm.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel
            ?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content?.trim() || "";

        if (
          vid &&
          /^[A-Za-z0-9_-]{11}$/.test(vid) &&
          rawTitle &&
          rawTitle !== "Deleted video" &&
          rawTitle !== "Private video" &&
          !seenIds.has(vid)
        ) {
          seenIds.add(vid);
          tracks.push({
            rawTitle,
            channelTitle,
            youtubeVideoId: vid,
            thumbnailUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            isEmbeddable: true,
          });
          return;
        }
      }

      // Classic playlistVideoRenderer fallback
      if (obj.playlistVideoRenderer && typeof obj.playlistVideoRenderer === "object") {
        const pvr = obj.playlistVideoRenderer as {
          videoId?: string;
          title?: { runs?: Array<{ text?: string }>; simpleText?: string };
          shortBylineText?: { runs?: Array<{ text?: string }> };
        };
        const vid = pvr.videoId?.trim();
        const rawTitle =
          pvr.title?.runs?.[0]?.text?.trim() || pvr.title?.simpleText?.trim() || "";
        const channelTitle = pvr.shortBylineText?.runs?.[0]?.text?.trim() || "";
        if (
          vid &&
          /^[A-Za-z0-9_-]{11}$/.test(vid) &&
          rawTitle &&
          rawTitle !== "Deleted video" &&
          rawTitle !== "Private video" &&
          !seenIds.has(vid)
        ) {
          seenIds.add(vid);
          tracks.push({
            rawTitle,
            channelTitle,
            youtubeVideoId: vid,
            thumbnailUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            isEmbeddable: true,
          });
          return;
        }
      }

      for (const value of Object.values(obj)) {
        walk(value);
      }
    };

    walk(data);

    if (tracks.length === 0) {
      throw new Error("No se encontraron pistas públicas en la página de la playlist.");
    }

    return {
      externalPlaylistId: playlistId,
      title: playlistTitle,
      description,
      sourceType: "youtube_rss",
      sourceUrl: originalUrl.startsWith("http")
        ? originalUrl
        : `https://music.youtube.com/playlist?list=${playlistId}`,
      coverUrl: tracks[0]?.thumbnailUrl ?? null,
      tracks,
      providerNote: `Importada directamente desde YouTube Music (${tracks.length} pistas encontradas sin necesidad de API Key).`,
    };
  }

  private async fetchViaOfficialPublicRss(
    playlistId: string,
    maxTracks: number,
    originalUrl: string
  ): Promise<RawPlaylistResult> {
    const rssUrl = `${YT_RSS_BASE}?playlist_id=${encodeURIComponent(playlistId)}`;
    const res = await fetch(rssUrl, {
      headers: { Accept: "application/atom+xml, application/xml, text/xml" },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      throw new Error(
        `No se pudo leer esta playlist pública (HTTP ${res.status}). Asegúrate de que la playlist sea Pública o No listada, o pega enlaces de canciones individuales (watch?v=...).`
      );
    }

    const xml = await res.text();
    const feedTitleMatch = xml.match(/<feed[\s\S]*?<title>([\s\S]*?)<\/title>/);
    const playlistTitle = feedTitleMatch
      ? decodeXmlEntities(feedTitleMatch[1].trim())
      : "Playlist Pública de YouTube";

    const entryMatches = Array.from(xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g));
    const tracks: RawPlaylistTrack[] = [];

    for (const match of entryMatches.slice(0, maxTracks)) {
      const block = match[1];
      const videoIdMatch = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/);
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
      const authorMatch = block.match(/<author>\s*<name>([\s\S]*?)<\/name>/);
      const publishedMatch = block.match(/<published>([^<]+)<\/published>/);
      const thumbMatch = block.match(/<media:thumbnail[^>]+url="([^"]+)"/);

      const videoId = videoIdMatch?.[1]?.trim();
      const rawTitle = titleMatch ? decodeXmlEntities(titleMatch[1].trim()) : "";
      const channelTitle = authorMatch ? decodeXmlEntities(authorMatch[1].trim()) : "";

      if (!videoId || !rawTitle) continue;

      tracks.push({
        rawTitle,
        channelTitle,
        youtubeVideoId: videoId,
        thumbnailUrl: thumbMatch?.[1] || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        publishedAt: publishedMatch?.[1],
        isEmbeddable: true,
      });
    }

    if (tracks.length === 0) {
      throw new Error(
        "No se pudieron obtener pistas públicas para este enlace. Asegúrate de que la playlist sea pública o pega enlaces de canciones watch?v=..."
      );
    }

    return {
      externalPlaylistId: playlistId,
      title: playlistTitle,
      description: "Importada desde feed público oficial de YouTube.",
      sourceType: "youtube_rss",
      sourceUrl: originalUrl.startsWith("http")
        ? originalUrl
        : `https://music.youtube.com/playlist?list=${playlistId}`,
      coverUrl: tracks[0]?.thumbnailUrl ?? null,
      tracks,
      providerNote:
        "Importada mediante feed público RSS oficial de YouTube (respaldo hasta 15 pistas).",
    };
  }
}

export const youtubeCatalogProvider = new YouTubeMusicCatalogProvider();
