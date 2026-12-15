import { buildApp } from "./app.js";
import { createDb } from "./db/client.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required (api_user connection string)");

const app = buildApp(createDb(url).db);
await app.listen({ host: process.env.HOST ?? "127.0.0.1", port: Number(process.env.PORT ?? 3000) });
console.log("API ready");
