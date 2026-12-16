import type { ExtractTablesWithRelations } from "drizzle-orm";
import type { BatchItem, BatchResponse } from "drizzle-orm/batch";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";

import * as schema from "./schema";

export * from "./schema";
export * from "./helpers/chunk";
export * from "./helpers/position";

export type Schema = typeof schema;

/**
 * Unified DB type for drizzle-orm/d1 and drizzle-orm/libsql.
 * Both expose async SQLite APIs plus batch([...]).
 */
export type DrizzleDB = BaseSQLiteDatabase<
  "async",
  unknown,
  Schema,
  ExtractTablesWithRelations<Schema>
> & {
  batch<U extends BatchItem<"sqlite">, T extends Readonly<[U, ...U[]]>>(
    batch: T
  ): Promise<BatchResponse<T>>;
};
