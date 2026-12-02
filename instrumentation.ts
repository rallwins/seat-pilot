import { initializeDatabase } from "./src/lib/database";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await initializeDatabase();
}
