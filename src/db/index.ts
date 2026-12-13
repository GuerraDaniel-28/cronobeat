import { PostgresRepository } from "./postgresRepository";
import { SqliteRepository } from "./sqliteRepository";
import type { IGameRepository } from "./types";

declare global {
  var __cronobeatRepo: IGameRepository | undefined;
}

/**
 * Returns the configured database repository singleton:
 * - PostgreSQL / Supabase when DATABASE_URL is present
 * - Local SQLite relational database automatically otherwise
 */
export async function getRepository(): Promise<IGameRepository> {
  if (!globalThis.__cronobeatRepo) {
    const dbUrl = process.env.DATABASE_URL?.trim();
    globalThis.__cronobeatRepo = dbUrl
      ? new PostgresRepository(dbUrl)
      : new SqliteRepository();
  }
  await globalThis.__cronobeatRepo.init();
  return globalThis.__cronobeatRepo;
}
