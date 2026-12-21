import { randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseDesign } from "../../app/landing-design.ts";
import { parseGuiDesign } from "../../app/gui-design.ts";
import { parseGuiCopy } from "../../app/gui-copy-schema.ts";

const reply = (statusCode, body) => ({
  statusCode,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  body: JSON.stringify(body),
});

export async function handler(event) {
  if (process.env.NETLIFY_DEV !== "true") return reply(404, { error: "Fonction indisponible." });
  if (event.httpMethod !== "POST") return reply(405, { error: "Méthode non autorisée." });

  const headers = event.headers || {};
  const host = headers.host || "";
  const origin = headers.origin || "";
  const ip = headers["x-nf-client-connection-ip"] || "";
  if (!/^localhost:\d+$|^127\.0\.0\.1:\d+$/i.test(host)
    || origin !== `http://${host}`
    || !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(ip)
    || !/^application\/json(?:\s*;|$)/i.test(headers["content-type"] || "")) {
    return reply(403, { error: "Enregistrement réservé au navigateur local." });
  }

  const body = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "";
  if (Buffer.byteLength(body, "utf8") > 1_000_000) return reply(413, { error: "Design trop volumineux." });

  let design;
  let filename = "landing-design.json";
  try {
    const data = JSON.parse(body);
    if (data?.kind === "application-copy") {
      design = parseGuiCopy(data.texts);
      filename = "gui-copy.json";
    } else if (data?.kind === "application") {
      design = parseGuiDesign(data.design);
      filename = "gui-design.json";
    } else {
      design = parseDesign(data);
    }
  } catch {
    return reply(400, { error: "Le design transmis est invalide." });
  }

  const path = join(process.cwd(), "app", filename);
  const temporary = join(process.cwd(), "app", `.landing-design-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify(design, null, 2)}\n`, { flag: "wx" });
    await rename(temporary, path);
    return reply(200, { ok: true });
  } catch (error) {
    console.error("Impossible d’enregistrer le design local :", error);
    await rm(temporary, { force: true }).catch((cleanupError) => console.error("Impossible de supprimer le fichier temporaire :", cleanupError));
    return reply(500, { error: "Impossible d’écrire le fichier dans le projet local." });
  }
}
