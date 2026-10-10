export type SqlValue = string | number | null;

/** The small SQL surface shared by Node SQLite and a hosted D1 binding. */
export interface ScoreDatabase {
  get<T>(sql: string, values?: SqlValue[]): Promise<T | undefined>;
  all<T>(sql: string, values?: SqlValue[]): Promise<T[]>;
  run(sql: string, values?: SqlValue[]): Promise<{ changes: number }>;
}

export interface RunRow {
  id: string;
  token_hash: string;
  started_at: string;
  expires_at: number;
}

export interface ScoreRow {
  run_id: string;
  score: number;
  display_alias: string;
  requested_alias: string | null;
  moderation: "approved" | "pending" | "rejected";
  request_hash: string;
  created_at: string;
  removed: number;
}
