// The API of the town hall platform. Pages are static files; only /api/* comes here.

const DAY = 24 * 3600 * 1000;
const SESSION = 30 * DAY;
const PAGE = 20;
const KINDS = ["Problem", "Wish", "Idea"];
const STATUSES = ["Sent", "Seen", "In progress", "Done"];
const PER_DAY = { posts: 20, comments: 100, flags: 20 };
const SIGNUPS_PER_IP = 20;
const FLAGS_TO_REMOVE = 3; // Nobody moderates the demo day and night.
const DEMO = 1; // The place where guests play.
const PHOTO = { bytes: 200_000, perPost: 3, perDay: 10 };

class Fail extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const reply = (data, status = 200, headers = {}) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow", ...headers },
  });

const today = () => new Date().toISOString().slice(0, 10);

const hex = (bytes) =>
  [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
const sha256 = async (text) =>
  hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const random = (size) => hex(crypto.getRandomValues(new Uint8Array(size)));

function text(value, max, name, { empty = false } = {}) {
  if (typeof value !== "string") throw new Fail(400, `${name} is missing`);
  const clean = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  if (/https?:|www\.|\b[a-z0-9-]+\.(com|net|org|ro|ru|io|xyz|top|info|zip)\b/i.test(clean)) throw new Fail(400, `${name}: links are not allowed`);
  if (!clean && !empty) throw new Fail(400, `${name} is empty`);
  if (clean.length > max)
    throw new Fail(400, `${name} is longer than ${max} characters`);
  return clean;
}

// The browser does the slow password hashing and sends the derived key.
function passwordKey(value) {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value))
    throw new Fail(400, "Password key is not valid");
  return value;
}

// ---- Free plan guard -------------------------------------------------------

async function usage(env) {
  const row = await env.DB.prepare(
    "SELECT writes, signups, bytes FROM usage WHERE day = ?",
  )
    .bind(today())
    .first();
  return row ?? { writes: 0, signups: 0, bytes: 0 };
}

const isReadonly = (env, used) =>
  used.writes >= Number(env.DAILY_WRITE_LIMIT) ||
  used.bytes >= Number(env.MAX_DB_BYTES);

// Every change goes through here, so that the rows written are counted.
async function write(env, statements, signups = 0) {
  const results = await env.DB.batch(statements);
  const rows = results.reduce((sum, r) => sum + (r.meta.rows_written ?? 0), 0);
  const bytes = results.at(-1)?.meta.size_after ?? 0;
  await env.DB.prepare(
    `INSERT INTO usage (day, writes, signups, bytes) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (day) DO UPDATE SET writes = writes + ?2, signups = signups + ?3, bytes = ?4`,
  )
    .bind(today(), rows + 1, signups, bytes)
    .run();
  return results;
}

async function room(env) {
  if (isReadonly(env, await usage(env))) {
    throw new Fail(
      503,
      "The free plan limit is reached. The site is read-only for now.",
      { paused: true },
    );
  }
}

async function underDailyLimit(env, table, column, userId) {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ? AND created > ?`,
  )
    .bind(userId, Date.now() - DAY)
    .first();
  if (row.n >= PER_DAY[table])
    throw new Fail(429, `Limit: ${PER_DAY[table]} ${table} in 24 hours`);
}

async function signupAllowed(env, request) {
  const used = await usage(env);
  if (used.signups >= Number(env.DAILY_SIGNUP_LIMIT))
    throw new Fail(429, "No more new accounts today");
  const ip = await sha256(
    `${today()}:${request.headers.get("CF-Connecting-IP") ?? "local"}`,
  );
  const seen = await env.DB.prepare(
    "SELECT n FROM signup_ips WHERE day = ? AND ip = ?",
  )
    .bind(today(), ip)
    .first();
  if (seen && seen.n >= SIGNUPS_PER_IP && env.LOCAL !== "1")
    throw new Fail(429, "Too many new accounts from your network today");
  return ip;
}

const countSignup = (env, ip) => [
  env.DB.prepare("DELETE FROM signup_ips WHERE day < ?").bind(today()),
  env.DB.prepare(
    "INSERT INTO signup_ips (day, ip, n) VALUES (?, ?, 1) ON CONFLICT (day, ip) DO UPDATE SET n = n + 1",
  ).bind(today(), ip),
];

// ---- Who may do what -------------------------------------------------------

const general = (user) => user?.role === "admin";
const manages = (user, place) =>
  general(user) || (user?.duty === "admin" && user.place === place);
const moderates = (user, place) =>
  manages(user, place) || (user?.duty === "moderator" && user.place === place);
// A guest of the town hall panel may look at the demo place and move its statuses.
const hallViewer = (user, place) =>
  moderates(user, place) || (user?.duty === "visitor" && place === DEMO);

const must = (user) => {
  if (!user) throw new Fail(401, "Sign in first");
  return user;
};
const allow = (ok) => {
  if (!ok) throw new Fail(403, "Not allowed");
};
// Only approved residents take part, and only in their own place.
function resident(user, place) {
  must(user);
  if (general(user)) return;
  if (user.residence !== "approved")
    throw new Fail(403, "The town hall has not approved your residence yet");
  if (user.place !== place)
    throw new Fail(403, "You can take part only in your own town");
}

const USER_FIELDS = `u.id, u.name, u.role, u.bio, u.duty, u.place_id AS place, u.residence,
  (SELECT name FROM places WHERE id = u.place_id) AS placeName, u.statement <> '' AS asked`;
const publicUser = ({ id, ...user }) => user;
const userByName = (env, name) =>
  env.DB.prepare(`SELECT ${USER_FIELDS} FROM users u WHERE u.name = ?`)
    .bind(name)
    .first();

// ---- Sessions --------------------------------------------------------------

const cookieToken = (request) =>
  /(?:^|;\s*)session=([0-9a-f]{64})/.exec(
    request.headers.get("Cookie") ?? "",
  )?.[1];

function cookie(url, token, maxAge) {
  const secure = url.protocol === "https:" ? "; Secure" : "";
  return `session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

async function currentUser(env, request) {
  const token = cookieToken(request);
  if (!token) return null;
  return env.DB.prepare(
    `SELECT ${USER_FIELDS} FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ? AND u.banned = 0`,
  )
    .bind(await sha256(token), Date.now())
    .first();
}

async function openSession(env, url, user, statements = [], signups = 0) {
  const token = random(32);
  await write(
    env,
    [
      ...statements,
      env.DB.prepare(
        "DELETE FROM sessions WHERE user_id = ? AND expires < ?",
      ).bind(user.id, Date.now()),
      env.DB.prepare(
        "INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)",
      ).bind(await sha256(token), user.id, Date.now() + SESSION),
    ],
    signups,
  );
  return reply({ user: publicUser(user) }, 200, {
    "Set-Cookie": cookie(url, token, SESSION / 1000),
  });
}

// One list of statements removes an account, for people who leave and for old guests.
const removal = (env, id) => [
  env.DB.prepare(
    "UPDATE posts SET score = score - (SELECT value FROM votes WHERE post_id = posts.id AND user_id = ?1) WHERE id IN (SELECT post_id FROM votes WHERE user_id = ?1)",
  ).bind(id),
  env.DB.prepare(
    "DELETE FROM flags WHERE kind = 'post' AND target_id IN (SELECT id FROM posts WHERE author_id = ?1)",
  ).bind(id),
  env.DB.prepare(
    "DELETE FROM flags WHERE kind = 'comment' AND target_id IN (SELECT id FROM comments WHERE author_id = ?1 OR post_id IN (SELECT id FROM posts WHERE author_id = ?1))",
  ).bind(id),
  env.DB.prepare("UPDATE comments SET text = '' WHERE author_id = ?").bind(id),
  env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id),
];

// ---- Routes ----------------------------------------------------------------

const routes = [];
const route = (method, path, handler, options = {}) =>
  routes.push({
    method,
    pattern: new RegExp(`^/api${path.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`),
    handler,
    ...options,
  });

route("GET", "/me", async ({ env, user }) =>
  reply({
    user: user && publicUser(user),
    readonly: isReadonly(env, await usage(env)),
  }),
);

route("GET", "/places", async ({ env }) => {
  const { results } = await env.DB.prepare(
    "SELECT id, name, kind FROM places ORDER BY id LIMIT 200",
  ).all();
  return reply({ places: results });
});

route("POST", "/register", async ({ env, url, body, request }) => {
  const name = text(body.name, 20, "User name");
  if (!/^[A-Za-z0-9_]{3,20}$/.test(name))
    throw new Fail(400, "User name: 3 to 20 letters, digits or _");
  if (/^guest_/i.test(name))
    throw new Fail(400, "Names that start with guest_ are reserved");
  const key = passwordKey(body.key);
  const place = await env.DB.prepare("SELECT id FROM places WHERE id = ?")
    .bind(Number(body.place) || 0)
    .first();
  if (!place || place.id === DEMO) throw new Fail(400, "Choose your town");
  const ip = await signupAllowed(env, request);
  if (
    await env.DB.prepare("SELECT 1 FROM users WHERE name = ?")
      .bind(name)
      .first()
  )
    throw new Fail(409, "This user name is taken");

  const salt = random(16);
  await write(env, [
    env.DB.prepare(
      "INSERT INTO users (name, salt, hash, created, place_id, residence) VALUES (?, ?, ?, ?, ?, 'pending')",
    ).bind(name, salt, await sha256(salt + key), Date.now(), place.id),
    ...countSignup(env, ip),
  ]);
  return openSession(env, url, await userByName(env, name), [], 1);
});
routes.at(-1).full = true;

// A visitor tries the site with one click, as a citizen or in the town hall panel.
route(
  "POST",
  "/guest",
  async ({ env, url, request, body }) => {
    const ip = await signupAllowed(env, request);
    const old = await env.DB.prepare(
      "SELECT id FROM users WHERE name LIKE 'guest!_%' ESCAPE '!' AND created < ? LIMIT 3",
    )
      .bind(Date.now() - DAY)
      .all();
    const name = `guest_${random(4)}`;
    await write(env, [
      ...old.results.flatMap((row) => removal(env, row.id)),
      env.DB.prepare(
        "INSERT INTO users (name, salt, hash, created, duty) VALUES (?, '', '', ?, ?)",
      ).bind(name, Date.now(), body.as === "hall" ? "visitor" : ""),
      ...countSignup(env, ip),
    ]);
    return openSession(env, url, await userByName(env, name), [], 1);
  },
  { guarded: true },
);

route("POST", "/login", async ({ env, url, body }) => {
  const name = text(body.name, 20, "User name");
  const key = passwordKey(body.key);
  const secret = await env.DB.prepare(
    "SELECT id, salt, hash, failed, locked_until, banned FROM users WHERE name = ?",
  )
    .bind(name)
    .first();
  const wrong = new Fail(401, "Wrong user name or password");
  if (!secret) throw wrong;
  if (secret.locked_until > Date.now())
    throw new Fail(429, "Too many tries. Wait 15 minutes.");
  if (secret.hash !== (await sha256(secret.salt + key))) {
    const failed = secret.failed + 1;
    await write(env, [
      env.DB.prepare(
        "UPDATE users SET failed = ?, locked_until = ? WHERE id = ?",
      ).bind(
        failed >= 10 ? 0 : failed,
        failed >= 10 ? Date.now() + 15 * 60 * 1000 : 0,
        secret.id,
      ),
    ]);
    throw wrong;
  }
  if (secret.banned) throw new Fail(403, "This account is blocked");
  const reset = secret.failed
    ? [
        env.DB.prepare("UPDATE users SET failed = 0 WHERE id = ?").bind(
          secret.id,
        ),
      ]
    : [];
  return openSession(env, url, await userByName(env, name), reset);
});
routes.at(-1).full = true;

route("POST", "/logout", async ({ env, url, request }) => {
  const token = cookieToken(request);
  if (token)
    await write(env, [
      env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(
        await sha256(token),
      ),
    ]);
  return reply({}, 200, { "Set-Cookie": cookie(url, "", 0) });
});

route(
  "PUT",
  "/me",
  async ({ env, user, body }) => {
    must(user);
    const bio = text(body.bio, 200, "Bio", { empty: true });
    await write(env, [
      env.DB.prepare("UPDATE users SET bio = ? WHERE id = ?").bind(
        bio,
        user.id,
      ),
    ]);
    return reply({});
  },
  { guarded: true },
);

route(
  "PUT",
  "/me/residence",
  async ({ env, user, body }) => {
    must(user);
    if (user.residence === "approved")
      throw new Fail(400, "Your residence is already approved");
    const statement = text(body.statement, 120, "Address");
    await write(env, [
      env.DB.prepare(
        "UPDATE users SET statement = ?, residence = 'pending' WHERE id = ?",
      ).bind(statement, user.id),
    ]);
    return reply({});
  },
  { guarded: true },
);
routes.at(-1).full = true;

// Not guarded: people can remove their data even when the site is read-only.
route("DELETE", "/me", async ({ env, url, user, body }) => {
  must(user);
  const row = await env.DB.prepare("SELECT salt, hash FROM users WHERE id = ?")
    .bind(user.id)
    .first();
  if (row.hash !== (await sha256(row.salt + passwordKey(body.key))))
    throw new Fail(403, "Wrong password");
  await write(env, removal(env, user.id));
  return reply({}, 200, { "Set-Cookie": cookie(url, "", 0) });
});

// ---- Posts -----------------------------------------------------------------

const POST_FIELDS = `p.id, p.kind, p.title, p.text, p.status, p.score, p.comments, p.created, u.name AS author, p.place_id AS place,
  COALESCE(v.value, 0) AS mine, f.post_id IS NOT NULL AS favourite, (SELECT group_concat(id) FROM photos WHERE post_id = p.id) AS photos`;
const POST_FROM = `FROM posts p JOIN users u ON u.id = p.author_id
  LEFT JOIN votes v ON v.post_id = p.id AND v.user_id = ?1
  LEFT JOIN favourites f ON f.post_id = p.id AND f.user_id = ?1`;

route("GET", "/posts", async ({ env, url, user }) => {
  const query = url.searchParams;
  const page = Math.min(
    Math.max(Number.parseInt(query.get("page") ?? "0", 10) || 0, 0),
    25,
  );
  const feed = query.get("feed") ?? "all";
  const where = [];
  const args = [user?.id ?? 0];
  const bind = (value) => `?${args.push(value)}`;
  if (query.get("author")) {
    where.push(
      `p.author_id = (SELECT id FROM users WHERE name = ${bind(query.get("author"))})`,
    );
  } else if (feed === "following") {
    must(user);
    where.push(
      "p.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ?1)",
    );
  } else if (feed === "favourites") {
    must(user);
    where.push("p.id IN (SELECT post_id FROM favourites WHERE user_id = ?1)");
  } else {
    where.push(
      `p.place_id = ${bind(Number(query.get("place")) || user?.place || DEMO)}`,
    );
  }
  if (query.get("view") === "work")
    where.push("p.status IN ('In progress', 'Done')");
  const search = (query.get("q") ?? "").slice(0, 40).replace(/[%_!]/g, "!$&");
  if (search) where.push(`p.title LIKE ${bind(`%${search}%`)} ESCAPE '!'`);

  const top = query.get("sort") === "top";
  const select = (extra, order, limit, offset) =>
    env.DB.prepare(
      `SELECT ${POST_FIELDS} ${POST_FROM} WHERE ${[...where, ...extra].join(" AND ")} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
    ).bind(...args);

  const { results } = await select(
    [],
    top ? "p.score DESC, p.created DESC" : "p.created DESC",
    PAGE + 1,
    page * PAGE,
  ).all();
  let posts = results.slice(0, PAGE);
  // Sorting by votes keeps a few new posts on top, so that they get a chance to be seen.
  if (top && page === 0) {
    const fresh = (
      await select(
        [`p.created > ${Date.now() - 2 * DAY}`],
        "p.created DESC",
        3,
        0,
      ).all()
    ).results;
    const ids = new Set(fresh.map((p) => p.id));
    posts = [...fresh, ...posts.filter((p) => !ids.has(p.id))];
  }
  return reply({ posts, more: results.length > PAGE });
});

async function findPost(env, id) {
  const post = await env.DB.prepare(
    "SELECT id, author_id, place_id AS place FROM posts WHERE id = ?",
  )
    .bind(Number(id) || 0)
    .first();
  if (!post) throw new Fail(404, "This post does not exist");
  return post;
}

route(
  "POST",
  "/posts",
  async ({ env, user, body }) => {
    resident(user, user?.place);
    if (!KINDS.includes(body.kind)) throw new Fail(400, "Unknown kind");
    const title = text(body.title, 80, "Title");
    const content = text(body.text, 600, "Text");
    await underDailyLimit(env, "posts", "author_id", user.id);
    const [result] = await write(env, [
      env.DB.prepare(
        "INSERT INTO posts (author_id, place_id, kind, title, text, created) VALUES (?, ?, ?, ?, ?, ?)",
      ).bind(user.id, user.place, body.kind, title, content, Date.now()),
    ]);
    return reply({ id: result.meta.last_row_id }, 201);
  },
  { guarded: true },
);

route("GET", "/posts/:id", async ({ env, user, params }) => {
  const post = await env.DB.prepare(
    `SELECT ${POST_FIELDS} ${POST_FROM} WHERE p.id = ?2`,
  )
    .bind(user?.id ?? 0, Number(params.id) || 0)
    .first();
  if (!post) throw new Fail(404, "This post does not exist");
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.parent_id AS parent, c.text, c.created, u.name AS author, u.duty FROM comments c
     LEFT JOIN users u ON u.id = c.author_id WHERE c.post_id = ? ORDER BY c.id LIMIT 300`,
  )
    .bind(post.id)
    .all();
  return reply({ post, comments: results });
});

route("DELETE", "/posts/:id", async ({ env, user, params }) => {
  must(user);
  const post = await findPost(env, params.id);
  allow(post.author_id === user.id || moderates(user, post.place));
  await write(env, [
    env.DB.prepare(
      "DELETE FROM flags WHERE kind = 'comment' AND target_id IN (SELECT id FROM comments WHERE post_id = ?)",
    ).bind(post.id),
    env.DB.prepare(
      "DELETE FROM flags WHERE kind = 'post' AND target_id = ?",
    ).bind(post.id),
    env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(post.id),
  ]);
  return reply({});
});

// The browser has already made the photo small. Only JPEG bytes are accepted.
route(
  "POST",
  "/posts/:id/photos",
  async ({ env, user, params, body }) => {
    must(user);
    const post = await findPost(env, params.id);
    resident(user, post.place);
    allow(post.author_id === user.id && !user.name.startsWith("guest_"));
    const bytes = new Uint8Array(body);
    if (
      bytes.length > PHOTO.bytes ||
      bytes[0] !== 0xff ||
      bytes[1] !== 0xd8 ||
      bytes[2] !== 0xff
    ) {
      throw new Fail(400, "A photo must be a JPEG under 200 KB");
    }
    const onPost = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM photos WHERE post_id = ?",
    )
      .bind(post.id)
      .first();
    if (onPost.n >= PHOTO.perPost)
      throw new Fail(429, `A post has at most ${PHOTO.perPost} photos`);
    const inDay = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM photos ph JOIN posts p ON p.id = ph.post_id WHERE p.author_id = ? AND ph.created > ?",
    )
      .bind(user.id, Date.now() - DAY)
      .first();
    if (inDay.n >= PHOTO.perDay)
      throw new Fail(429, `Limit: ${PHOTO.perDay} photos in 24 hours`);
    await write(env, [
      env.DB.prepare(
        "INSERT INTO photos (post_id, data, created) VALUES (?, ?, ?)",
      ).bind(post.id, body, Date.now()),
    ]);
    return reply({}, 201);
  },
  { guarded: true, raw: true },
);
routes.at(-1).full = true;

route("GET", "/media/:id", async ({ env, params }) => {
  const row = await env.DB.prepare("SELECT data FROM photos WHERE id = ?")
    .bind(Number(params.id) || 0)
    .first();
  if (!row) throw new Fail(404, "This photo does not exist");
  return new Response(new Uint8Array(row.data), {
    headers: {
      "Content-Type": "image/jpeg",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=86400",
    },
  });
});

route(
  "PUT",
  "/posts/:id/vote",
  async ({ env, user, params, body }) => {
    must(user);
    if (![-1, 0, 1].includes(body.value))
      throw new Fail(400, "A vote is -1, 0 or 1");
    const post = await findPost(env, params.id);
    resident(user, post.place);
    // One transaction: move the score by the difference, then store the vote.
    await write(env, [
      env.DB.prepare(
        "UPDATE posts SET score = score + ?1 - COALESCE((SELECT value FROM votes WHERE post_id = ?2 AND user_id = ?3), 0) WHERE id = ?2",
      ).bind(body.value, post.id, user.id),
      body.value === 0
        ? env.DB.prepare(
            "DELETE FROM votes WHERE post_id = ? AND user_id = ?",
          ).bind(post.id, user.id)
        : env.DB.prepare(
            "INSERT INTO votes (post_id, user_id, value) VALUES (?1, ?2, ?3) ON CONFLICT (post_id, user_id) DO UPDATE SET value = ?3",
          ).bind(post.id, user.id, body.value),
    ]);
    const row = await env.DB.prepare("SELECT score FROM posts WHERE id = ?")
      .bind(post.id)
      .first();
    return reply({ score: row.score, mine: body.value });
  },
  { guarded: true },
);

route(
  "PUT",
  "/posts/:id/favourite",
  async ({ env, user, params, body }) => {
    must(user);
    const post = await findPost(env, params.id);
    const sql = body.on
      ? "INSERT OR IGNORE INTO favourites (user_id, post_id) VALUES (?, ?)"
      : "DELETE FROM favourites WHERE user_id = ? AND post_id = ?";
    await write(env, [env.DB.prepare(sql).bind(user.id, post.id)]);
    return reply({});
  },
  { guarded: true },
);

route(
  "PUT",
  "/posts/:id/status",
  async ({ env, user, params, body }) => {
    must(user);
    if (!STATUSES.includes(body.status)) throw new Fail(400, "Unknown status");
    const post = await findPost(env, params.id);
    allow(hallViewer(user, post.place));
    await write(env, [
      env.DB.prepare("UPDATE posts SET status = ? WHERE id = ?").bind(
        body.status,
        post.id,
      ),
    ]);
    return reply({});
  },
  { guarded: true },
);

route(
  "POST",
  "/posts/:id/comments",
  async ({ env, user, params, body }) => {
    must(user);
    const post = await findPost(env, params.id);
    resident(user, post.place);
    const content = text(body.text, 300, "Comment");
    let parent = null;
    if (body.parent != null) {
      const row = await env.DB.prepare(
        "SELECT id FROM comments WHERE id = ? AND post_id = ?",
      )
        .bind(Number(body.parent) || 0, post.id)
        .first();
      if (!row) throw new Fail(404, "The comment you answer does not exist");
      parent = row.id;
    }
    await underDailyLimit(env, "comments", "author_id", user.id);
    await write(env, [
      env.DB.prepare(
        "INSERT INTO comments (post_id, author_id, parent_id, text, created) VALUES (?, ?, ?, ?, ?)",
      ).bind(post.id, user.id, parent, content, Date.now()),
      env.DB.prepare(
        "UPDATE posts SET comments = comments + 1 WHERE id = ?",
      ).bind(post.id),
    ]);
    return reply({}, 201);
  },
  { guarded: true },
);

// The row stays, with no text, so that the answers under it keep their place.
route("DELETE", "/comments/:id", async ({ env, user, params }) => {
  must(user);
  const comment = await env.DB.prepare(
    "SELECT c.id, c.author_id, p.place_id AS place FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ?",
  )
    .bind(Number(params.id) || 0)
    .first();
  if (!comment) throw new Fail(404, "This comment does not exist");
  allow(comment.author_id === user.id || moderates(user, comment.place));
  await write(env, [
    env.DB.prepare(
      "DELETE FROM flags WHERE kind = 'comment' AND target_id = ?",
    ).bind(comment.id),
    env.DB.prepare("UPDATE comments SET text = '' WHERE id = ?").bind(
      comment.id,
    ),
  ]);
  return reply({});
});

// ---- People ----------------------------------------------------------------

route("GET", "/users/:name", async ({ env, user, params }) => {
  const row = await env.DB.prepare(
    `SELECT u.name, u.bio, u.role, u.duty, u.banned, u.place_id AS place, (SELECT name FROM places WHERE id = u.place_id) AS placeName,
       (SELECT COUNT(*) FROM follows WHERE followee_id = u.id) AS followers,
       (SELECT COUNT(*) FROM follows WHERE follower_id = u.id) AS following,
       EXISTS (SELECT 1 FROM follows WHERE follower_id = ?1 AND followee_id = u.id) AS followed
     FROM users u WHERE u.name = ?2`,
  )
    .bind(user?.id ?? 0, decodeURIComponent(params.name))
    .first();
  if (!row) throw new Fail(404, "This user does not exist");
  if (!manages(user, row.place)) delete row.banned;
  return reply(row);
});

route(
  "PUT",
  "/users/:name/follow",
  async ({ env, user, params, body }) => {
    must(user);
    const other = await env.DB.prepare("SELECT id FROM users WHERE name = ?")
      .bind(params.name)
      .first();
    if (!other) throw new Fail(404, "This user does not exist");
    if (other.id === user.id) throw new Fail(400, "You cannot follow yourself");
    const sql = body.on
      ? "INSERT OR IGNORE INTO follows (follower_id, followee_id) VALUES (?, ?)"
      : "DELETE FROM follows WHERE follower_id = ? AND followee_id = ?";
    await write(env, [env.DB.prepare(sql).bind(user.id, other.id)]);
    return reply({});
  },
  { guarded: true },
);

route(
  "POST",
  "/flags",
  async ({ env, user, body }) => {
    must(user);
    if (!["post", "comment"].includes(body.kind))
      throw new Fail(400, "Unknown kind");
    const sql =
      body.kind === "post"
        ? "SELECT id, place_id AS place FROM posts WHERE id = ?"
        : "SELECT c.id, p.place_id AS place FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ?";
    const row = await env.DB.prepare(sql)
      .bind(Number(body.id) || 0)
      .first();
    if (!row) throw new Fail(404, "Nothing to report");
    resident(user, row.place);
    await underDailyLimit(env, "flags", "user_id", user.id);
    await write(env, [
      env.DB.prepare(
        "INSERT OR IGNORE INTO flags (kind, target_id, user_id, created) VALUES (?, ?, ?, ?)",
      ).bind(body.kind, row.id, user.id, Date.now()),
    ]);
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM flags WHERE kind = ? AND target_id = ?").bind(body.kind, row.id).first();
  if (n >= FLAGS_TO_REMOVE && env.ACCOUNTS !== "full") {
    const sql = body.kind === "post"
      ? "DELETE FROM posts WHERE id = ? AND author_id <> (SELECT id FROM users WHERE name = 'demo')"
      : "UPDATE comments SET text = '' WHERE id = ?";
    await write(env, [env.DB.prepare(sql).bind(row.id)]);
  }
    return reply({}, 201);
  },
  { guarded: true },
);

// ---- Town hall -------------------------------------------------------------

route("GET", "/hall", async ({ env, url, user }) => {
  must(user);
  const place = Number(url.searchParams.get("place")) || user.place;
  allow(hallViewer(user, place));
  const [residents, team, status, flags] = await env.DB.batch([
    env.DB.prepare(
      "SELECT name, statement FROM users WHERE place_id = ? AND residence = 'pending' AND banned = 0 ORDER BY created LIMIT 50",
    ).bind(place),
    env.DB.prepare(
      "SELECT name, duty FROM users WHERE place_id = ? AND duty IN ('admin', 'moderator') ORDER BY duty, name LIMIT 50",
    ).bind(place),
    env.DB.prepare(
      "SELECT status, COUNT(*) AS n FROM posts WHERE place_id = ? GROUP BY status",
    ).bind(place),
    env.DB.prepare(
      `SELECT f.kind, f.target_id AS id, COUNT(*) AS reports, p.id AS post, COALESCE(c.text, p.title) AS text, u.name AS author
       FROM flags f
       LEFT JOIN comments c ON f.kind = 'comment' AND c.id = f.target_id
       JOIN posts p ON p.id = CASE f.kind WHEN 'post' THEN f.target_id ELSE c.post_id END
       LEFT JOIN users u ON u.id = COALESCE(c.author_id, p.author_id)
       WHERE p.place_id = ? GROUP BY f.kind, f.target_id ORDER BY reports DESC LIMIT 50`,
    ).bind(place),
  ]);
  return reply({
    place,
    residents: residents.results,
    team: team.results,
    status: status.results,
    flags: flags.results,
    canManage: manages(user, place),
    usage: general(user) ? await usage(env) : null,
    limit: Number(env.DAILY_WRITE_LIMIT),
  });
});

async function findUser(env, name) {
  const other = await env.DB.prepare(
    "SELECT id, role, duty, residence, place_id AS place FROM users WHERE name = ?",
  )
    .bind(String(name ?? ""))
    .first();
  if (!other) throw new Fail(404, "This user does not exist");
  return other;
}

route(
  "PUT",
  "/hall/residents/:name",
  async ({ env, user, params, body }) => {
    must(user);
    const other = await findUser(env, params.name);
    allow(manages(user, other.place));
    if (!["approved", "rejected"].includes(body.decision))
      throw new Fail(400, "Unknown decision");
    // The address is not needed after the decision, so it is deleted.
    await write(env, [
      env.DB.prepare(
        "UPDATE users SET residence = ?, statement = '' WHERE id = ?",
      ).bind(body.decision, other.id),
    ]);
    return reply({});
  },
  { guarded: true },
);

route(
  "PUT",
  "/hall/moderators/:name",
  async ({ env, user, params, body }) => {
    must(user);
    const other = await findUser(env, params.name);
    allow(
      manages(user, other.place) &&
        other.role !== "admin" &&
        other.duty !== "admin",
    );
    if (body.on && other.residence !== "approved")
      throw new Fail(400, "Approve this resident first");
    await write(env, [
      env.DB.prepare("UPDATE users SET duty = ? WHERE id = ?").bind(
        body.on ? "moderator" : "",
        other.id,
      ),
    ]);
    return reply({});
  },
  { guarded: true },
);

route("PUT", "/hall/blocked/:name", async ({ env, user, params, body }) => {
  must(user);
  const other = await findUser(env, params.name);
  allow(
    manages(user, other.place) &&
      other.role !== "admin" &&
      (general(user) || other.duty !== "admin"),
  );
  const statements = [
    env.DB.prepare("UPDATE users SET banned = ? WHERE id = ?").bind(
      Number(Boolean(body.on)),
      other.id,
    ),
  ];
  if (body.on)
    statements.push(
      env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(other.id),
    );
  await write(env, statements);
  return reply({});
});

// The general admin gives each place its one admin.
route(
  "PUT",
  "/hall/admin",
  async ({ env, user, body }) => {
    allow(general(user));
    const other = await findUser(env, body.name);
    const place = await env.DB.prepare("SELECT id FROM places WHERE id = ?")
      .bind(Number(body.place) || 0)
      .first();
    if (!place) throw new Fail(404, "This place does not exist");
    await write(env, [
      env.DB.prepare(
        "UPDATE users SET duty = '' WHERE place_id = ? AND duty = 'admin'",
      ).bind(place.id),
      env.DB.prepare(
        "UPDATE users SET duty = 'admin', place_id = ?, residence = 'approved', statement = '' WHERE id = ?",
      ).bind(place.id, other.id),
    ]);
    return reply({});
  },
  { guarded: true },
);

route(
  "POST",
  "/hall/places",
  async ({ env, user, body }) => {
    allow(general(user));
    const name = text(body.name, 40, "Name");
    if (!["county", "town", "commune"].includes(body.kind))
      throw new Fail(400, "Unknown kind");
    if (
      await env.DB.prepare("SELECT 1 FROM places WHERE name = ?")
        .bind(name)
        .first()
    )
      throw new Fail(409, "This place exists");
    await write(env, [
      env.DB.prepare("INSERT INTO places (name, kind) VALUES (?, ?)").bind(
        name,
        body.kind,
      ),
    ]);
    return reply({}, 201);
  },
  { guarded: true },
);

// Each night the demo goes back to its examples: nothing that visitors wrote stays.
async function reset(env) {
  const demo = "(SELECT id FROM users WHERE name = 'demo')";
  await env.DB.batch(
    [
      "DELETE FROM flags",
      `DELETE FROM comments WHERE author_id IS NOT ${demo} OR parent_id IS NOT NULL`,
      "DELETE FROM votes",
      "DELETE FROM favourites",
      "DELETE FROM follows",
      `DELETE FROM posts WHERE author_id IS NOT ${demo}`,
      "DELETE FROM users WHERE name NOT IN ('demo', 'demo_neighbour')",
      "UPDATE posts SET score = 0, comments = (SELECT COUNT(*) FROM comments WHERE post_id = posts.id)",
      "UPDATE posts SET status = CASE kind WHEN 'Problem' THEN 'In progress' WHEN 'Wish' THEN 'Seen' ELSE 'Sent' END",
      "DELETE FROM signup_ips",
    ].map((sql) => env.DB.prepare(sql)),
  );
}

export default {
  async scheduled(event, env) {
    if (env.ACCOUNTS !== "full") await reset(env);
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      let match;
      const found = routes.find(
        (r) =>
          r.method === request.method && (match = r.pattern.exec(url.pathname)),
      );
      if (!found || (found.full && env.ACCOUNTS !== "full")) throw new Fail(404, "Not found");

      let body = {};
      if (request.method !== "GET") {
        // A change must come from a page of this site.
        if (request.headers.get("Origin") !== url.origin)
          throw new Fail(403, "Wrong origin");
        if (found.raw) {
          if (Number(request.headers.get("Content-Length")) > PHOTO.bytes)
            throw new Fail(413, "A photo must be a JPEG under 200 KB");
          body = await request.arrayBuffer();
        } else {
          const raw = await request.text();
          if (raw.length > 4000) throw new Fail(413, "Too large");
          try {
            body = raw ? JSON.parse(raw) : {};
          } catch {
            throw new Fail(400, "Not valid JSON");
          }
          if (typeof body !== "object" || body === null)
            throw new Fail(400, "Not valid JSON");
        }
      }

      const user = await currentUser(env, request);
      if (found.guarded || url.pathname === "/api/register") await room(env);
      return await found.handler({
        env,
        request,
        url,
        user,
        body,
        params: match.groups ?? {},
      });
    } catch (error) {
      if (error instanceof Fail)
        return reply({ error: error.message, ...error.extra }, error.status);
      // Most often: the free database quota of the day is used up.
      console.error(error);
      return reply(
        {
          error: "The service is paused. Try again after 00:00 UTC.",
          paused: true,
        },
        503,
      );
    }
  },
};
