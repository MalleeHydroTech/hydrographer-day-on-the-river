import type { ScoreDatabase, SqlValue } from "./database";

/** Structural types keep the core portable without a browser dependency on provider SDKs. */
export interface D1Statement {
  bind(...values: SqlValue[]): D1Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface D1Binding { prepare(sql: string): D1Statement }

export class D1ScoreDatabase implements ScoreDatabase {
  constructor(private readonly binding: D1Binding) {}
  async get<T>(sql: string, values: SqlValue[] = []): Promise<T | undefined> {
    return (await this.binding.prepare(sql).bind(...values).first<T>()) ?? undefined;
  }
  async all<T>(sql: string, values: SqlValue[] = []): Promise<T[]> {
    return (await this.binding.prepare(sql).bind(...values).all<T>()).results;
  }
  async run(sql: string, values: SqlValue[] = []): Promise<{ changes: number }> {
    const result = await this.binding.prepare(sql).bind(...values).run();
    return { changes: result.meta.changes };
  }
}
