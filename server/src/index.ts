import { buildApp } from "./app.js";
import { pool } from "./db/client.js";

const app = await buildApp();
const port = Number(process.env.PORT ?? 3001);
await app.listen({ port, host: process.env.HOST ?? "127.0.0.1" });
const close = async () => { await app.close(); await pool.end(); process.exit(0); };
process.on("SIGINT", close);
process.on("SIGTERM", close);
