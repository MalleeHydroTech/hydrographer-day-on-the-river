import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import type { ScoreDatabase, SqlValue } from "./database";

export class SqliteScoreDatabase implements ScoreDatabase {
  readonly database: DatabaseSync;

  constructor(filename: string) {
    this.database = new DatabaseSync(filename);
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    this.database.exec(readFileSync(new URL("./migrations/0001_scores.sql", import.meta.url), "utf8"));
  }

  async get<T>(sql: string, values: SqlValue[] = []): Promise<T | undefined> {
    return this.database.prepare(sql).get(...values) as T | undefined;
  }

  async all<T>(sql: string, values: SqlValue[] = []): Promise<T[]> {
    return this.database.prepare(sql).all(...values) as T[];
  }

  async run(sql: string, values: SqlValue[] = []): Promise<{ changes: number }> {
    const result = this.database.prepare(sql).run(...values);
    return { changes: Number(result.changes) };
  }

  close(): void { this.database.close(); }
}
