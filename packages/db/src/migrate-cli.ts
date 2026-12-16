import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

import * as schema from "./schema";
import { migrate } from "./migrate";
import { seed } from "./seed";

const url = process.env.DATABASE_URL ?? "file:./data/beacon.db";

const client = createClient({ url });
const db = drizzle(client, { schema });

await migrate(db);
await seed(db);
console.log(`Migrated and seeded: ${url}`);
