import type { ParsedTrackQuery } from "./types";

const NOISE_PATTERNS: RegExp[] = [
  /\((?:official|video|music\s*video|lyric\s*video|lyrics?|audio|official\s*audio|official\s*music\s*video|official\s*video|official\s*lyric\s*video|visualizer|hd|hq|4k|8k|remaster(?:ed|izado)?(?:\s*\d{4})?|\d{4}\s*remaster(?:ed|izado)?|revisited|revisitad[ao]|taylor'?s\s*version|deluxe(?:\s*edition)?|\d+(?:th|st|nd|rd)?\s*anniversary(?:\s*edition)?|acoustic|ac[úu]stico|unplugged|live(?:\s+at[^)]*)?|en\s*vivo|re-?recorded|regrabada?|cover(?:\s*version)?|explicit|clean|album\s*version|single\s*version|radio\s*edit|radio\s*mix|original\s*mix|mv|m\/v|full\s*song|with\s*lyrics|sub\s*español)[^)]*\)/gi,
  /\[(?:official|video|music\s*video|lyric\s*video|lyrics?|audio|official\s*audio|official\s*music\s*video|official\s*video|visualizer|hd|hq|4k|remaster(?:ed|izado)?(?:\s*\d{4})?|\d{4}\s*remaster(?:ed|izado)?|revisited|revisitad[ao]|taylor'?s\s*version|deluxe(?:\s*edition)?|\d+(?:th|st|nd|rd)?\s*anniversary(?:\s*edition)?|acoustic|ac[úu]stico|unplugged|live(?:\s+at[^\]]*)?|en\s*vivo|re-?recorded|regrabada?|cover(?:\s*version)?|explicit|mv|m\/v|lyrics?)[^\]]*\]/gi,
  /\s*\|\s*(?:official|lyrics?|music\s*video|audio|hd|4k|vevo).*$/gi,
  /\s*[-–—]\s*(?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics?|remastered(?:\s*\d{4})?|revisited|revisitad[ao]|taylor'?s\s*version|acoustic|ac[úu]stico|en\s*vivo)$/gi,
  /\s+\b(?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|4k\s*remaster)\b/gi,
];

const NON_ORIGINAL_RE =
  /\b(karaoke|instrumental|nightcore|slowed|reverb|8d\s*audio|mashup|megamix|hour\s*loop|1\s*hour|sped\s*up|parody|parodia|ringtone|baby\s+lullaby|lullaby\s+version|8-bit|podcast|interview|entrevista|full\s*album|album\s*completo|álbum\s*completo)\b/i;

const FEAT_RE = /\s*(?:\(|\[)?\b(?:feat\.?|ft\.?|featuring|with|con|x)\b[^)\]]*(?:\)|\])?/gi;

export function normalizeForComparison(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanNoise(raw: string): string {
  let out = raw;
  for (const pattern of NOISE_PATTERNS) {
    out = out.replace(pattern, " ");
  }
  return out
    .replace(/[""«»]/g, '"')
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—:|]+|[\s\-–—:|]+$/g, "")
    .trim();
}

function cleanChannelToArtist(channelTitle: string): { artist: string; isTopic: boolean } {
  const isTopic = /\s*-\s*Topic$/i.test(channelTitle);
  const artist = channelTitle
    .replace(/\s*-\s*Topic$/i, "")
    .replace(/VEVO$/i, "")
    .replace(/\s*Official$/i, "")
    .replace(/\s*Music$/i, "")
    .trim();
  return { artist, isTopic };
}

/**
 * Parses a YouTube / YouTube Music track title + channel into clean artist & song title.
 * Handles Topic auto-generated tracks, VEVO uploads, and "Artist - Song (Official Video)".
 */
export function parseYouTubeTrackTitle(
  rawTitle: string,
  channelTitle: string
): ParsedTrackQuery {
  const isLikelyCoverOrLive = NON_ORIGINAL_RE.test(rawTitle);
  const { artist: channelArtist, isTopic } = cleanChannelToArtist(channelTitle);
  const cleanedRaw = cleanNoise(rawTitle);

  // YouTube Music "- Topic" channels have pure song title in rawTitle and artist in channelTitle
  if (isTopic && channelArtist) {
    const cleanTitle = cleanedRaw.replace(FEAT_RE, "").trim() || cleanedRaw;
    return {
      artist: channelArtist,
      title: cleanTitle,
      isLikelyCoverOrLive,
      isTopicChannel: true,
      cleanedRaw,
    };
  }

  // Standard "Artist - Track Title" format
  const separatorMatch = cleanedRaw.match(/^(.+?)\s+[-–—:]\s+(.+)$/);
  if (separatorMatch) {
    const leftArtist = separatorMatch[1].replace(FEAT_RE, "").trim();
    const rightTitle = separatorMatch[2].replace(FEAT_RE, "").trim();

    if (leftArtist && rightTitle) {
      // Handle multi-artist prefix like "Lady Gaga, Bruno Mars" -> take primary artist cleanly
      const primaryArtist = leftArtist.split(/\s*[,&]\s*/)[0]?.trim() || leftArtist;
      return {
        artist: primaryArtist,
        title: rightTitle,
        isLikelyCoverOrLive,
        isTopicChannel: false,
        cleanedRaw,
      };
    }
  }

  // Quoted title fallback: Artist "Title"
  const quotedMatch = cleanedRaw.match(/^(.+?)\s+"([^"]+)"/);
  if (quotedMatch) {
    return {
      artist: quotedMatch[1].trim(),
      title: quotedMatch[2].trim(),
      isLikelyCoverOrLive,
      isTopicChannel: false,
      cleanedRaw,
    };
  }

  // Fallback to channel name as artist
  return {
    artist: channelArtist || "",
    title: cleanedRaw.replace(FEAT_RE, "").trim() || cleanedRaw,
    isLikelyCoverOrLive,
    isTopicChannel: false,
    cleanedRaw,
  };
}
