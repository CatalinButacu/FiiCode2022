// The public demo as it is deployed: anonymous guests only.
import assert from "node:assert/strict";
import { execSync, spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { after, before, test } from "node:test";

const PORT = 8796;
const BASE = `http://127.0.0.1:${PORT}`;
const STATE = ".wrangler/demo-test";
const run = (command) => execSync(`npx wrangler ${command}`, { stdio: "pipe" });
let server;

before(async () => {
  rmSync(STATE, { recursive: true, force: true });
  run(`d1 migrations apply town-square --local --persist-to ${STATE}`);
  server = spawn(`npx wrangler dev --port ${PORT} --ip 127.0.0.1 --persist-to ${STATE} --var LOCAL:1 --test-scheduled`, { shell: true, stdio: "ignore" });
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${BASE}/api/me`)).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The local Worker did not start");
});

after(() => {
  if (process.platform === "win32") execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: "ignore" });
  else server.kill();
});

function client() {
  let cookie = "";
  return async (method, path, body) => {
    const response = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { Cookie: cookie, Origin: BASE, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: response.status, headers: response.headers, ...(await response.json()) };
  };
}

const guest = async () => {
  const who = client();
  await who("POST", "/guest", { as: "citizen" });
  return who;
};

test("there is no sign up, no password login and no upload", async () => {
  const visitor = await guest();
  const key = "a".repeat(64);
  for (const [method, path, body] of [
    ["POST", "/register", { name: "real", key, place: 2 }],
    ["POST", "/login", { name: "demo", key }],
    ["PUT", "/me/residence", { statement: "My home" }],
    ["POST", "/posts/1/photos", {}],
  ]) {
    assert.equal((await visitor(method, path, body)).status, 404, path);
  }
});

test("examples are dated at the contest, and pages ask not to be indexed", async () => {
  const data = await client()("GET", "/posts");
  assert.equal(data.posts.length, 3);
  assert.ok(data.posts.every((p) => new Date(p.created).getUTCFullYear() === 2022 && p.comments === 1));
  assert.match(data.headers.get("x-robots-tag"), /noindex/);
  for (const page of ["/", "/admin.html"]) assert.match((await fetch(BASE + page)).headers.get("x-robots-tag"), /noindex/);
});

test("attack text stays text, and links are refused", async () => {
  const visitor = await guest();
  const attack = "<script>alert(1)</script> '; DROP TABLE posts; --";
  const { id } = await visitor("POST", "/posts", { kind: "Problem", title: attack, text: attack });
  assert.equal((await visitor("GET", `/posts/${id}`)).post.title, attack);
  assert.equal((await visitor("GET", `/posts?q=${encodeURIComponent("' OR 1=1 --")}`)).posts.length, 0);
  for (const link of ["see https://bad.example/x", "www.bad.example", "go to bad-site.ru now"]) {
    assert.equal((await visitor("POST", "/posts", { kind: "Idea", title: "Link", text: link })).status, 400, link);
    assert.equal((await visitor("POST", `/posts/${id}/comments`, { text: link })).status, 400, link);
  }
});

test("three reports remove a post", async () => {
  const author = await guest();
  const { id } = await author("POST", "/posts", { kind: "Idea", title: "Bad", text: "Bad." });
  for (let i = 0; i < 3; i++) await (await guest())("POST", "/flags", { kind: "post", id });
  assert.equal((await author("GET", `/posts/${id}`)).status, 404);
});

test("the nightly reset leaves only the examples", async () => {
  const visitor = await guest();
  const [example] = (await visitor("GET", "/posts")).posts.filter((p) => p.author === "demo");
  await visitor("POST", `/posts/${example.id}/comments`, { text: "Mine." });
  await visitor("PUT", `/posts/${example.id}/vote`, { value: 1 });
  assert.ok((await fetch(`${BASE}/__scheduled?cron=0+3+*+*+*`)).ok);
  const after = (await client()("GET", "/posts")).posts;
  assert.equal(after.length, 3);
  assert.ok(after.every((p) => p.author === "demo" && p.score === 0 && p.comments === 1));
  assert.equal((await visitor("GET", "/me")).user, null);
});
