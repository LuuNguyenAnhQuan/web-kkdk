// Chạy bản build qua HTTPS: npm run build, đặt TLS_PFX và TLS_PASS, rồi npm run start:https.
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import next from "next";

const { TLS_PFX, TLS_PASS } = process.env;
if (!TLS_PFX) throw new Error("Đặt TLS_PFX là đường dẫn file chứng chỉ .pfx (tạo bằng tao-chung-chi.ps1).");
const port = Number(process.env.PORT ?? 3443);

const app = next({ dev: false });
await app.prepare();
const handle = app.getRequestHandler();
createServer({ pfx: readFileSync(TLS_PFX), passphrase: TLS_PASS }, handle).listen(port, "0.0.0.0", () => console.log(`https://localhost:${port}`));
