// Functional tests of the whole API on a local Worker with a local database.
import assert from "node:assert/strict";
import { execSync, spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { after, before, test } from "node:test";

const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;
const STATE = ".wrangler/test";
const run = (command) => execSync(`npx wrangler ${command}`, { stdio: "pipe" });
const sql = (statement) =>
  run(
    `d1 execute town-square --local --persist-to ${STATE} --command "${statement}"`,
  );
let server;

before(async () => {
  rmSync(STATE, { recursive: true, force: true });
  run(`d1 migrations apply town-square --local --persist-to ${STATE}`);
  server = spawn(
    `npx wrangler dev --port ${PORT} --ip 127.0.0.1 --persist-to ${STATE} --var LOCAL:1`,
    { shell: true, stdio: "ignore" },
  );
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
  // Stop the whole tree that this test started, by its process id.
  if (process.platform === "win32")
    execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: "ignore" });
  else server.kill();
});

function client() {
  let cookie = "";
  return async (method, path, body, origin = BASE) => {
    const response = await fetch(`${BASE}/api${path}`, {
      method,
      headers: {
        Cookie: cookie,
        Origin: origin,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: response.status, ...(await response.json()) };
  };
}

const KEY = "a".repeat(64);
const ana = client();
const bob = client();
const guest = client();
let post;

test("two people can register, and names are unique", async () => {
  assert.equal(
    (await ana("POST", "/register", { name: "ana", key: KEY })).user.role,
    "member",
  );
  assert.equal(
    (await bob("POST", "/register", { name: "bob", key: KEY })).status,
    200,
  );
  assert.equal(
    (await guest("POST", "/register", { name: "ANA", key: KEY })).status,
    409,
  );
  assert.equal(
    (await guest("POST", "/register", { name: "a b", key: KEY })).status,
    400,
  );
  assert.equal((await ana("GET", "/me")).user.name, "ana");
});

test("sign in checks the password, sign out ends the session", async () => {
  const other = client();
  assert.equal(
    (await other("POST", "/login", { name: "ana", key: "b".repeat(64) }))
      .status,
    401,
  );
  assert.equal(
    (await other("POST", "/login", { name: "ana", key: KEY })).status,
    200,
  );
  await other("POST", "/logout");
  assert.equal((await other("GET", "/me")).user, null);
});

test("only signed-in people from this site can change things", async () => {
  const draft = {
    kind: "Problem",
    title: "Dark street",
    text: "The lamp is out.",
  };
  assert.equal((await guest("POST", "/posts", draft)).status, 401);
  assert.equal(
    (await ana("POST", "/posts", draft, "https://example.org")).status,
    403,
  );
  assert.equal(
    (await ana("POST", "/posts", { ...draft, title: " " })).status,
    400,
  );
  const created = await ana("POST", "/posts", draft);
  assert.equal(created.status, 201);
  post = created.id;
  assert.equal((await guest("GET", "/posts")).posts[0].title, "Dark street");
});

test("a vote counts once for each person", async () => {
  await bob("PUT", `/posts/${post}/vote`, { value: 1 });
  assert.equal(
    (await bob("PUT", `/posts/${post}/vote`, { value: 1 })).score,
    1,
  );
  assert.equal(
    (await ana("PUT", `/posts/${post}/vote`, { value: 1 })).score,
    2,
  );
  assert.equal(
    (await bob("PUT", `/posts/${post}/vote`, { value: -1 })).score,
    0,
  );
  assert.equal(
    (await bob("PUT", `/posts/${post}/vote`, { value: 0 })).score,
    1,
  );
});

test("comments can be answered, and only the writer can remove one", async () => {
  await bob("POST", `/posts/${post}/comments`, { text: "Same here." });
  const [first] = (await ana("GET", `/posts/${post}`)).comments;
  await ana("POST", `/posts/${post}/comments`, {
    text: "Thanks.",
    parent: first.id,
  });
  assert.equal((await ana("DELETE", `/comments/${first.id}`)).status, 403);
  assert.equal((await bob("DELETE", `/comments/${first.id}`)).status, 200);
  const data = await ana("GET", `/posts/${post}`);
  assert.deepEqual(
    data.comments.map((c) => [c.text, c.parent]),
    [
      ["", null],
      ["Thanks.", first.id],
    ],
  );
});

test("follow and favourites fill their own feeds", async () => {
  assert.equal((await bob("GET", "/posts?feed=following")).posts.length, 0);
  await bob("PUT", "/users/ana/follow", { on: true });
  assert.equal((await bob("GET", "/posts?feed=following")).posts.length, 1);
  assert.equal((await bob("GET", "/users/ana")).followers, 1);
  await bob("PUT", `/posts/${post}/favourite`, { on: true });
  assert.equal(
    (await bob("GET", "/posts?feed=favourites&sort=top")).posts[0].favourite,
    1,
  );
});

test("members cannot delete posts of others, set a status or use admin pages", async () => {
  assert.equal((await bob("DELETE", `/posts/${post}`)).status, 403);
  assert.equal(
    (await bob("PUT", `/posts/${post}/status`, { status: "Done" })).status,
    403,
  );
  assert.equal((await bob("GET", "/admin/flags")).status, 403);
});

test("an admin sees reports, names staff, blocks people and removes posts", async () => {
  await client()("POST", "/register", { name: "root", key: KEY });
  sql("UPDATE users SET role = 'admin' WHERE name = 'root'");
  const root = client();
  await root("POST", "/login", { name: "root", key: KEY });
  await bob("POST", "/flags", { kind: "post", id: post });
  assert.equal((await root("GET", "/admin/flags")).flags[0].reports, 1);
  assert.equal(
    (await root("PUT", "/admin/users/bob", { role: "staff" })).status,
    200,
  );
  assert.equal(
    (await bob("PUT", `/posts/${post}/status`, { status: "Seen" })).status,
    200,
  );
  await root("PUT", "/admin/users/bob", { banned: true });
  assert.equal((await bob("GET", "/me")).user, null);
  assert.equal(
    (await client()("POST", "/login", { name: "bob", key: KEY })).status,
    403,
  );
  await root("PUT", "/admin/users/bob", { banned: false });
  await bob("POST", "/login", { name: "bob", key: KEY });
  assert.equal((await root("DELETE", `/posts/${post}`)).status, 200);
  assert.equal((await guest("GET", `/posts/${post}`)).status, 404);
  assert.equal((await root("GET", "/admin/flags")).flags.length, 0);
});

test("deleting an account removes its posts and its votes", async () => {
  const { id } = await bob("POST", "/posts", {
    kind: "Wish",
    title: "Trees",
    text: "More shade.",
  });
  await ana("PUT", `/posts/${id}/vote`, { value: 1 });
  await ana("POST", `/posts/${id}/comments`, { text: "Yes." });
  assert.equal(
    (await ana("DELETE", "/me", { key: "b".repeat(64) })).status,
    403,
  );
  assert.equal((await ana("DELETE", "/me", { key: KEY })).status, 200);
  const data = await bob("GET", `/posts/${id}`);
  assert.equal(data.post.score, 0);
  assert.deepEqual(
    [data.comments[0].text, data.comments[0].author],
    ["", null],
  );
  assert.equal((await guest("GET", "/users/ana")).status, 404);
});

test("each change is counted against the free plan", async () => {
  const root = client();
  await root("POST", "/login", { name: "root", key: KEY });
  const before = (await root("GET", "/admin/flags")).usage;
  await bob("POST", "/posts", { kind: "Idea", title: "Count me", text: "Count me." });
  const after = (await root("GET", "/admin/flags")).usage;
  // One post writes its row, its index rows and the counter itself.
  assert.ok(after.writes - before.writes > 2, `counted ${after.writes - before.writes}`);
  assert.ok(after.bytes > 0);
});

test("reports on a deleted account go away with it", async () => {
  const cat = client();
  await cat("POST", "/register", { name: "cat", key: KEY });
  const { id } = await cat("POST", "/posts", { kind: "Wish", title: "Bench", text: "A bench." });
  await bob("POST", `/posts/${id}/comments`, { text: "Where?" });
  const comment = (await bob("GET", `/posts/${id}`)).comments[0].id;
  await bob("POST", "/flags", { kind: "post", id });
  await cat("POST", "/flags", { kind: "comment", id: comment });
  const root = client();
  await root("POST", "/login", { name: "root", key: KEY });
  assert.equal((await root("GET", "/admin/flags")).flags.length, 2);
  await cat("DELETE", "/me", { key: KEY });
  assert.deepEqual((await root("GET", "/admin/flags")).flags, []);
});

test("a visitor can try the site as a guest, and old guests are removed", async () => {
  const visitor = client();
  const { user } = await visitor("POST", "/guest");
  assert.match(user.name, /^guest_[0-9a-f]{8}$/);
  assert.equal((await visitor("POST", "/posts", { kind: "Idea", title: "Hello", text: "Hello." })).status, 201);
  assert.equal((await client()("POST", "/register", { name: "guest_me", key: KEY })).status, 400);
  assert.equal((await client()("POST", "/login", { name: user.name, key: KEY })).status, 401);
  sql(`UPDATE users SET created = 0 WHERE name = '${user.name}'`);
  await client()("POST", "/guest");
  assert.equal((await client()("GET", `/users/${user.name}`)).status, 404);
});

test("the site turns read-only when the daily budget is used", async () => {
  sql(
    `UPDATE usage SET writes = 70000 WHERE day = '${new Date().toISOString().slice(0, 10)}'`,
  );
  assert.equal((await bob("GET", "/me")).readonly, true);
  const refused = await bob("POST", "/posts", {
    kind: "Idea",
    title: "Later",
    text: "Later.",
  });
  assert.equal(refused.status, 503);
  assert.equal(refused.paused, true);
  assert.equal(
    (await client()("POST", "/register", { name: "late", key: KEY })).status,
    503,
  );
  assert.equal((await bob("GET", "/posts")).status, 200);
  assert.equal((await bob("POST", "/logout")).status, 200);
});
