import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { handler } from "../netlify/functions/save-landing-design.mjs";

test("enregistre uniquement un design valide depuis le serveur et le navigateur locaux", async () => {
  const previous = process.env.NETLIFY_DEV;
  const originalDir = process.cwd();
  const dir = await mkdtemp(join(tmpdir(), "eureka-landing-test-"));
  const event = {
    httpMethod: "POST",
    headers: {
      host: "localhost:8888",
      origin: "http://localhost:8888",
      "x-nf-client-connection-ip": "::1",
      "content-type": "application/json",
    },
    body: JSON.stringify({ elements: { title: { text: "Bonjour" } }, additions: [] }),
  };
  try {
    await mkdir(join(dir, "app"));
    process.chdir(dir);
    delete process.env.NETLIFY_DEV;
    assert.equal((await handler(event)).statusCode, 404);
    process.env.NETLIFY_DEV = "true";
    assert.equal((await handler({ ...event, headers: { ...event.headers, origin: "https://example.com" } })).statusCode, 403);
    assert.equal((await handler({ ...event, headers: { ...event.headers, "x-nf-client-connection-ip": "192.0.2.1" } })).statusCode, 403);
    assert.equal((await handler({ ...event, body: "{}" })).statusCode, 400);
    assert.equal((await handler(event)).statusCode, 200);
    assert.deepEqual(JSON.parse(await readFile(join(dir, "app", "landing-design.json"), "utf8")), JSON.parse(event.body));
  } finally {
    process.chdir(originalDir);
    if (previous === undefined) delete process.env.NETLIFY_DEV;
    else process.env.NETLIFY_DEV = previous;
    await rm(dir, { recursive: true, force: true });
  }
});
