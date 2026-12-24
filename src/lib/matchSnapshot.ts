import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { deflateSync, inflateSync } from "node:zlib";
import type { MatchState } from "@/domain/types";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function getSnapshotKey(): Buffer {
  const secret =
    process.env.SNAPSHOT_SECRET?.trim() || "cronobeat-serverless-snapshot-v1";
  return createHash("sha256").update(secret).digest();
}

/**
 * Compresses and encrypts the full authoritative MatchState into an opaque
 * spoiler-free base64url token so serverless cold starts on Vercel (ephemeral /tmp SQLite)
 * can transparently restore a match without ever exposing deck or track titles to clients.
 */
export function sealMatchSnapshot(match: MatchState): string {
  const key = getSnapshotKey();
  const iv = randomBytes(IV_LENGTH);
  const compressed = deflateSync(Buffer.from(JSON.stringify(match), "utf8"));

  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return Buffer.concat([iv, authTag, encrypted]).toString("base64url");
}

/**
 * Decrypts, decompresses, and validates a sealed match snapshot token.
 * Returns null if tampered, corrupted, or belonging to a different match ID.
 */
export function unsealMatchSnapshot(
  token: string,
  expectedMatchId?: string
): MatchState | null {
  if (!token || typeof token !== "string") return null;

  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length <= IV_LENGTH + AUTH_TAG_LENGTH) return null;

    const iv = raw.subarray(0, IV_LENGTH);
    const authTag = raw.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
    const ciphertext = raw.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

    const key = getSnapshotKey();
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);

    const decompressed = inflateSync(
      Buffer.concat([decipher.update(ciphertext), decipher.final()])
    );
    const parsed = JSON.parse(decompressed.toString("utf8")) as MatchState;

    if (!parsed || typeof parsed !== "object" || !parsed.id || !Array.isArray(parsed.players)) {
      return null;
    }

    if (expectedMatchId && parsed.id !== expectedMatchId) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}
