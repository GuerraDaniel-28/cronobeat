import type { PlaylistRecord, RejectedTrackReport, SongMetadata } from "@/domain/types";

export interface RawPlaylistTrack {
  rawTitle: string;
  channelTitle: string;
  youtubeVideoId: string;
  thumbnailUrl: string;
  publishedAt?: string;
  isEmbeddable: boolean;
}

export interface RawPlaylistResult {
  externalPlaylistId: string;
  title: string;
  description: string;
  sourceType: "youtube_api" | "youtube_rss";
  sourceUrl: string;
  coverUrl: string | null;
  tracks: RawPlaylistTrack[];
  providerNote: string;
}

export interface ParsedTrackQuery {
  artist: string;
  title: string;
  isLikelyCoverOrLive: boolean;
  isTopicChannel: boolean;
  cleanedRaw: string;
}

export type MetadataVerificationOutcome =
  | {
      status: "verified";
      song: SongMetadata;
    }
  | {
      status: "rejected";
      report: RejectedTrackReport;
    };

export interface PlaylistImportResult {
  playlist: PlaylistRecord;
  rejectedTracks: RejectedTrackReport[];
  providerNote: string;
}

export interface IMusicCatalogProvider {
  readonly providerName: string;
  extractPlaylistId(input: string): string | null;
  fetchPlaylist(
    urlOrId: string,
    options?: { apiKey?: string; maxTracks?: number; disableDefaultApiKey?: boolean }
  ): Promise<RawPlaylistResult>;
}

export interface IMetadataVerificationService {
  verifyTrack(
    raw: RawPlaylistTrack,
    options?: { useMusicBrainz?: boolean }
  ): Promise<MetadataVerificationOutcome>;
}
