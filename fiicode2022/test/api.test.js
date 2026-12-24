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
    `npx wrangler dev --port ${PORT} --ip 127.0.0.1 --persist-to ${STATE} --var LOCAL:1 --var ACCOUNTS:full`,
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
  const call = async (method, path, body, origin = BASE) => {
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
  call.upload = async (id, bytes) => {
    const response = await fetch(`${BASE}/api/posts/${id}/photos`, { method: "POST", headers: { Cookie: cookie, Origin: BASE }, body: bytes });
    return { status: response.status };
  };
  return call;
}

const KEY = "a".repeat(64);
const IASI = 2;
const PASCANI = 3;
const join = (who, name, place = IASI) => who("POST", "/register", { name, key: KEY, place });
const approve = (name) => sql(`UPDATE users SET residence = 'approved' WHERE name = '${name}'`);
const signedIn = async (name) => {
  const who = client();
  await who("POST", "/login", { name, key: KEY });
  return who;
};
const ana = client();
const bob = client();
const guest = client();
let post;

test("two people can register, and names are unique", async () => {
  assert.equal(
    (await join(ana, "ana")).user.role,
    "member",
  );
  assert.equal(
    (await join(bob, "bob")).status,
    200,
  );
  assert.equal(
    (await join(guest, "ANA")).status,
    409,
  );
  assert.equal(
    (await guest("POST", "/register", { name: "a b", key: KEY })).status,
    400,
  );
  assert.equal((await ana("GET", "/me")).user.name, "ana");
  approve("ana");
  approve("bob");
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
  assert.equal((await guest("GET", "/posts?place=2")).posts[0].title, "Dark street");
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

test("members cannot delete posts of others, set a status or open the town hall", async () => {
  assert.equal((await bob("DELETE", `/posts/${post}`)).status, 403);
  assert.equal((await bob("PUT", `/posts/${post}/status`, { status: "Done" })).status, 403);
  assert.equal((await bob("GET", "/hall")).status, 403);
});

test("the general admin names one admin for each place", async () => {
  await join(client(), "root");
  sql("UPDATE users SET role = 'admin', residence = 'approved' WHERE name = 'root'");
  await join(client(), "mayor");
  await join(client(), "other", PASCANI);
  const root = await signedIn("root");
  assert.equal((await bob("PUT", "/hall/admin", { name: "mayor", place: IASI })).status, 403);
  await root("PUT", "/hall/admin", { name: "mayor", place: IASI });
  await root("PUT", "/hall/admin", { name: "other", place: PASCANI });
  await join(client(), "second");
  await root("PUT", "/hall/admin", { name: "second", place: IASI });
  const team = (await root("GET", `/hall?place=${IASI}`)).team;
  assert.deepEqual(team.map((p) => [p.name, p.duty]), [["second", "admin"]]);
  await root("PUT", "/hall/admin", { name: "mayor", place: IASI });
});

test("a resident takes part only after the town admin approves the address", async () => {
  const eve = client();
  await join(eve, "eve");
  const draft = { kind: "Problem", title: "Noise", text: "At night." };
  assert.equal((await eve("POST", "/posts", draft)).status, 403);
  assert.equal((await eve("PUT", "/me/residence", { statement: "Lake street" })).status, 200);
  const stranger = await signedIn("other");
  assert.equal((await stranger("PUT", "/hall/residents/eve", { decision: "approved" })).status, 403);
  const mayor = await signedIn("mayor");
  assert.deepEqual((await mayor("GET", "/hall")).residents.find((r) => r.name === "eve"), { name: "eve", statement: "Lake street" });
  await mayor("PUT", "/hall/residents/eve", { decision: "approved" });
  assert.equal((await mayor("GET", "/hall")).residents.some((r) => r.name === "eve"), false);
  assert.equal((await eve("POST", "/posts", draft)).status, 201);
});

test("the town admin adds moderators; staff of another place can do nothing here", async () => {
  const mayor = await signedIn("mayor");
  const stranger = await signedIn("other");
  assert.equal((await stranger("PUT", `/posts/${post}/status`, { status: "Seen" })).status, 403);
  assert.equal((await stranger("DELETE", `/posts/${post}`)).status, 403);
  assert.equal((await stranger("PUT", "/hall/moderators/bob", { on: true })).status, 403);
  assert.equal((await stranger("PUT", "/hall/blocked/bob", { on: true })).status, 403);
  assert.equal((await mayor("PUT", "/hall/moderators/bob", { on: true })).status, 200);
  assert.equal((await bob("PUT", `/posts/${post}/status`, { status: "In progress" })).status, 200);
  assert.equal((await bob("PUT", "/hall/residents/eve", { decision: "rejected" })).status, 403);
  await bob("POST", `/posts/${post}/comments`, { text: "We are on it." });
  assert.equal((await ana("GET", `/posts/${post}`)).comments.at(-1).duty, "moderator");
  assert.equal((await ana("GET", "/posts?view=work")).posts.length, 1);
  assert.equal((await ana("GET", "/posts?q=dark")).posts.length, 1);
  assert.equal((await ana("GET", "/posts?q=%25")).posts.length, 0);
  await mayor("PUT", "/hall/moderators/bob", { on: false });
});

test("reports reach the town hall, which can block people and remove posts", async () => {
  const mayor = await signedIn("mayor");
  await bob("POST", "/flags", { kind: "post", id: post });
  assert.equal((await mayor("GET", "/hall")).flags[0].reports, 1);
  await mayor("PUT", "/hall/blocked/bob", { on: true });
  assert.equal((await bob("GET", "/me")).user, null);
  assert.equal((await client()("POST", "/login", { name: "bob", key: KEY })).status, 403);
  await mayor("PUT", "/hall/blocked/bob", { on: false });
  await bob("POST", "/login", { name: "bob", key: KEY });
  assert.equal((await mayor("DELETE", `/posts/${post}`)).status, 200);
  assert.equal((await guest("GET", `/posts/${post}`)).status, 404);
  assert.equal((await mayor("GET", "/hall")).flags.length, 0);
});

test("a photo must be a small JPEG, and it goes away with its post", async () => {
  const { id } = await bob("POST", "/posts", { kind: "Problem", title: "Pothole", text: "Deep." });
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
  assert.equal((await ana.upload(id, jpeg)).status, 403);
  assert.equal((await bob.upload(id, new TextEncoder().encode("<svg/>"))).status, 400);
  assert.equal((await bob.upload(id, new Uint8Array(300_000).fill(0xff))).status, 413);
  assert.equal((await bob.upload(id, jpeg)).status, 201);
  const photo = (await guest("GET", `/posts/${id}`)).post?.photos ?? (await ana("GET", `/posts/${id}`)).post.photos;
  const file = await fetch(`${BASE}/api/media/${photo}`);
  assert.equal(file.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), jpeg);
  await bob("DELETE", `/posts/${id}`);
  assert.equal((await fetch(`${BASE}/api/media/${photo}`)).status, 404);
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
  const before = (await root("GET", "/hall")).usage;
  await bob("POST", "/posts", { kind: "Idea", title: "Count me", text: "Count me." });
  const after = (await root("GET", "/hall")).usage;
  // One post writes its row, its index rows and the counter itself.
  assert.ok(after.writes - before.writes > 2, `counted ${after.writes - before.writes}`);
  assert.ok(after.bytes > 0);
});

test("reports on a deleted account go away with it", async () => {
  const cat = client();
  await join(cat, "cat");
  approve("cat");
  const { id } = await cat("POST", "/posts", { kind: "Wish", title: "Bench", text: "A bench." });
  await bob("POST", `/posts/${id}/comments`, { text: "Where?" });
  const comment = (await bob("GET", `/posts/${id}`)).comments[0].id;
  await bob("POST", "/flags", { kind: "post", id });
  await cat("POST", "/flags", { kind: "comment", id: comment });
  const root = client();
  await root("POST", "/login", { name: "root", key: KEY });
  assert.equal((await root("GET", "/hall")).flags.length, 2);
  await cat("DELETE", "/me", { key: KEY });
  assert.deepEqual((await root("GET", "/hall")).flags, []);
});

test("a visitor can try the site as a guest, and old guests are removed", async () => {
  const visitor = client();
  const { user } = await visitor("POST", "/guest");
  assert.match(user.name, /^guest_[0-9a-f]{8}$/);
  assert.equal((await visitor("POST", "/posts", { kind: "Idea", title: "Hello", text: "Hello." })).status, 201);
  assert.equal((await join(client(), "guest_me")).status, 400);
  assert.equal((await client()("POST", "/login", { name: user.name, key: KEY })).status, 401);
  sql(`UPDATE users SET created = 0 WHERE name = '${user.name}'`);
  await client()("POST", "/guest");
  assert.equal((await client()("GET", `/users/${user.name}`)).status, 404);
});

test("a town hall guest can look at the demo town and move a status, nothing else", async () => {
  const visitor = client();
  await visitor("POST", "/guest", { as: "hall" });
  const hall = await visitor("GET", "/hall");
  assert.equal(hall.canManage, false);
  assert.ok(hall.residents.some((r) => r.name === "demo_neighbour"));
  const [example] = (await visitor("GET", "/posts")).posts;
  assert.equal((await visitor("PUT", `/posts/${example.id}/status`, { status: "Done" })).status, 200);
  assert.equal((await visitor("DELETE", `/posts/${example.id}`)).status, 403);
  assert.equal((await visitor("PUT", "/hall/residents/demo_neighbour", { decision: "approved" })).status, 403);
  assert.equal((await visitor("PUT", "/hall/blocked/demo", { on: true })).status, 403);
  assert.equal((await visitor("GET", "/hall?place=2")).status, 403);
  assert.equal((await client()("POST", "/register", { name: "sneaky", key: KEY, place: 1 })).status, 400);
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
    (await join(client(), "late")).status,
    503,
  );
  assert.equal((await bob("GET", "/posts")).status, 200);
  assert.equal((await bob("POST", "/logout")).status, 200);
});
