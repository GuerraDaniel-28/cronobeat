import { aiSongVerifier, type AiVerifierOptions } from "./aiYearVerifier";
import type {
  IMetadataVerificationService,
  MetadataVerificationOutcome,
  RawPlaylistTrack,
} from "./types";

/**
 * Multi-Source + AI Musical Metadata & Original Release Year Verification Service.
 * Delegates to AiSongVerifierService (Google Gemini AI + Wikidata + MusicBrainz + iTunes + Deezer).
 */
export class MusicMetadataVerificationService implements IMetadataVerificationService {
  async verifyTrack(
    raw: RawPlaylistTrack,
    options?: AiVerifierOptions
  ): Promise<MetadataVerificationOutcome> {
    return aiSongVerifier.verifyRawTrack(raw, options);
  }
}

export const metadataVerificationService = new MusicMetadataVerificationService();
