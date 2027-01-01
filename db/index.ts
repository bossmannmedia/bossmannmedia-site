import { drizzle } from "drizzle-orm/netlify-db";
import * as schema from "./schema.js";

export const db = drizzle({ schema });

// Transactions keep a connection open between requests. If it drops while idle, the next one
// opens a new connection. Without a listener, Node would stop the whole function instead.
db.$client.pool?.on("error", (error: Error) => console.warn("An idle database connection closed:", error.message));
