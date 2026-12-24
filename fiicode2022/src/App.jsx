import { useCallback, useEffect, useState } from "react";
import { PAUSED, api, passwordKey } from "./api.js";

const KINDS = ["Problem", "Wish", "Idea"];
const STATUSES = ["Sent", "Seen", "In progress", "Done"];

const when = (time) =>
  new Date(time).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const userLink = (name) =>
  name ? <a href={`#/u/${name}`}>{name}</a> : <span>deleted account</span>;

function useRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const change = () => setHash(window.location.hash);
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  return hash.replace(/^#\/?/, "").split("/");
}

// Loads data and can load it again after a change.
function useData(path, report) {
  const [state, setState] = useState({ path: null, data: null, error: "" });
  const reload = useCallback(
    () =>
      api("GET", path).then(
        (data) => setState({ path, data, error: "" }),
        (error) => {
          report(error);
          setState({ path, data: null, error: error.message });
        },
      ),
    [path, report],
  );
  useEffect(() => {
    reload();
  }, [reload]);
  const current = state.path === path;
  return [current ? state.data : null, current ? state.error : "", reload];
}

function Form({ onSubmit, children, className }) {
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    await onSubmit(Object.fromEntries(new FormData(form)), form);
    setBusy(false);
  };
  return (
    <form className={className} onSubmit={submit}>
      <fieldset disabled={busy}>{children}</fieldset>
    </form>
  );
}

function PostCard({ post, me, act, after }) {
  const staff = me && me.role !== "member";
  const canDelete = me && (me.name === post.author || me.role === "admin");
  const vote = (value) =>
    act(
      () =>
        api("PUT", `/posts/${post.id}/vote`, {
          value: post.mine === value ? 0 : value,
        }),
      after,
    );
  return (
    <article className="card post">
      <div className="votes">
        <button
          aria-label="Vote for"
          aria-pressed={post.mine === 1}
          onClick={() => vote(1)}
        >
          ▲
        </button>
        <strong>{post.score}</strong>
        <button
          aria-label="Vote against"
          aria-pressed={post.mine === -1}
          onClick={() => vote(-1)}
        >
          ▼
        </button>
      </div>
      <div className="content">
        <p className="meta">
          {post.kind} · {post.status} · {userLink(post.author)} ·{" "}
          {when(post.created)}
        </p>
        <h2>
          <a href={`#/post/${post.id}`}>{post.title}</a>
        </h2>
        <p className="text">{post.text}</p>
        <div className="row">
          <a href={`#/post/${post.id}`}>{post.comments} comments</a>
          {me && (
            <>
              <button
                aria-pressed={!!post.favourite}
                onClick={() =>
                  act(
                    () =>
                      api("PUT", `/posts/${post.id}/favourite`, {
                        on: !post.favourite,
                      }),
                    after,
                  )
                }
              >
                {post.favourite ? "★ Saved" : "☆ Save"}
              </button>
              <button
                onClick={() =>
                  act(
                    () => api("POST", "/flags", { kind: "post", id: post.id }),
                    after,
                    "Reported to the admin.",
                  )
                }
              >
                Report
              </button>
            </>
          )}
          {canDelete && (
            <button
              onClick={() =>
                window.confirm("Delete this post?") &&
                act(() => api("DELETE", `/posts/${post.id}`), after)
              }
            >
              Delete
            </button>
          )}
          {staff && (
            <select
              aria-label="Status"
              value={post.status}
              onChange={(e) =>
                act(
                  () =>
                    api("PUT", `/posts/${post.id}/status`, {
                      status: e.target.value,
                    }),
                  after,
                )
              }
            >
              {STATUSES.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          )}
        </div>
      </div>
    </article>
  );
}

function PostList({ query, me, act, report }) {
  const [page, setPage] = useState(0);
  const [data, error, reload] = useData(`/posts?${query}&page=${page}`, report);
  if (error) return <p>{error}</p>;
  if (!data) return <p>Loading…</p>;
  return (
    <>
      {data.posts.length === 0 && <p>No posts here yet.</p>}
      {data.posts.map((post) => (
        <PostCard key={post.id} post={post} me={me} act={act} after={reload} />
      ))}
      <div className="row">
        {page > 0 && (
          <button onClick={() => setPage(page - 1)}>Previous page</button>
        )}
        {data.more && (
          <button onClick={() => setPage(page + 1)}>Next page</button>
        )}
      </div>
    </>
  );
}

function Feed({ me, act, report, setMe }) {
  const [sort, setSort] = useState("top");
  const [feed, setFeed] = useState("all");
  const [version, setVersion] = useState(0);
  const send = (fields, form) =>
    act(
      () => api("POST", "/posts", fields),
      () => {
        form.reset();
        setSort("new");
        setFeed("all");
        setVersion((v) => v + 1);
      },
    );
  return (
    <>
      {me ? (
        <Form className="card stack" onSubmit={send}>
          <h2>New post</h2>
          <select name="kind" aria-label="Kind">
            {KINDS.map((kind) => (
              <option key={kind}>{kind}</option>
            ))}
          </select>
          <input
            name="title"
            placeholder="Title"
            aria-label="Title"
            maxLength={80}
            required
          />
          <textarea
            name="text"
            placeholder="What happens, and where?"
            aria-label="Text"
            maxLength={600}
            required
          />
          <button>Publish</button>
        </Form>
      ) : (
        <section className="card">
          <h2>Report it. Vote on it. See it done.</h2>
          <ol>
            <li>Post a problem, a wish or an idea about your town.</li>
            <li>Vote and comment on the posts of other people.</li>
            <li>Staff set the status: Sent, Seen, In progress, Done.</li>
          </ol>
          <div className="row">
            <button onClick={() => act(() => api("POST", "/guest"), (data) => setMe(data.user))}>Try as guest</button>
            <a href="#/account">Sign in or create an account</a>
          </div>
          <p className="meta">A guest needs no password. Guest accounts and their posts are removed after one day.</p>
        </section>
      )}
      <div className="row">
        <label>
          Sort{" "}
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="top">Top</option>
            <option value="new">New</option>
          </select>
        </label>
        {me && (
          <label>
            Show{" "}
            <select value={feed} onChange={(e) => setFeed(e.target.value)}>
              <option value="all">Everyone</option>
              <option value="following">People I follow</option>
              <option value="favourites">Saved</option>
            </select>
          </label>
        )}
      </div>
      <PostList
        key={`${sort}-${feed}-${version}`}
        query={`sort=${sort}&feed=${me ? feed : "all"}`}
        me={me}
        act={act}
        report={report}
      />
    </>
  );
}

function Comments({ all, parent, me, act, post, reload }) {
  const [open, setOpen] = useState(null);
  const answer = (id) => (fields, form) =>
    act(
      () =>
        api("POST", `/posts/${post}/comments`, {
          text: fields.text,
          parent: id,
        }),
      () => {
        form.reset();
        setOpen(null);
        return reload();
      },
    );
  return (
    <ul className="thread">
      {all
        .filter((c) => c.parent === parent)
        .map((c) => (
          <li key={c.id}>
            <p className="meta">
              {userLink(c.author)} · {when(c.created)}
            </p>
            <p className="text">{c.text || <em>Comment removed</em>}</p>
            {me && c.text && (
              <div className="row">
                <button
                  className="link"
                  onClick={() => setOpen(open === c.id ? null : c.id)}
                >
                  Reply
                </button>
                <button
                  className="link"
                  onClick={() =>
                    act(
                      () =>
                        api("POST", "/flags", { kind: "comment", id: c.id }),
                      reload,
                      "Reported to the admin.",
                    )
                  }
                >
                  Report
                </button>
                {(me.name === c.author || me.role === "admin") && (
                  <button
                    className="link"
                    onClick={() =>
                      act(() => api("DELETE", `/comments/${c.id}`), reload)
                    }
                  >
                    Delete
                  </button>
                )}
              </div>
            )}
            {open === c.id && (
              <CommentForm label="Your reply" onSubmit={answer(c.id)} />
            )}
            <Comments
              all={all}
              parent={c.id}
              me={me}
              act={act}
              post={post}
              reload={reload}
            />
          </li>
        ))}
    </ul>
  );
}

function CommentForm({ label, onSubmit }) {
  return (
    <Form onSubmit={onSubmit}>
      <div className="row">
        <input
          name="text"
          aria-label={label}
          placeholder={label}
          maxLength={300}
          required
        />
        <button>Send</button>
      </div>
    </Form>
  );
}

function PostPage({ id, me, act, report }) {
  const [data, error, reload] = useData(`/posts/${id}`, report);
  if (error) return <p>{error}</p>;
  if (!data) return <p>Loading…</p>;
  const send = (fields, form) =>
    act(
      () => api("POST", `/posts/${id}/comments`, { text: fields.text }),
      () => {
        form.reset();
        return reload();
      },
    );
  return (
    <>
      <PostCard post={data.post} me={me} act={act} after={reload} />
      {me && <CommentForm label="Write a comment" onSubmit={send} />}
      <Comments
        all={data.comments}
        parent={null}
        me={me}
        act={act}
        post={data.post.id}
        reload={reload}
      />
    </>
  );
}

function Profile({ name, me, act, report }) {
  const [data, error, reload] = useData(
    `/users/${encodeURIComponent(name)}`,
    report,
  );
  if (error) return <p>{error}</p>;
  if (!data) return <p>Loading…</p>;
  const admin = me?.role === "admin" && data.role !== "admin";
  const change = (body) =>
    act(() => api("PUT", `/admin/users/${data.name}`, body), reload);
  return (
    <>
      <section className="card">
        <h2>{data.name}</h2>
        <p className="meta">
          {data.role !== "member" && `${data.role} · `}
          {data.followers} followers · follows {data.following}
          {!!data.banned && " · blocked"}
        </p>
        <p className="text">{data.bio}</p>
        <div className="row">
          {me && me.name !== data.name && (
            <button
              onClick={() =>
                act(
                  () =>
                    api("PUT", `/users/${data.name}/follow`, {
                      on: !data.followed,
                    }),
                  reload,
                )
              }
            >
              {data.followed ? "Unfollow" : "Follow"}
            </button>
          )}
          {admin && (
            <>
              <button
                onClick={() =>
                  change({ role: data.role === "staff" ? "member" : "staff" })
                }
              >
                {data.role === "staff" ? "Remove staff role" : "Make staff"}
              </button>
              <button onClick={() => change({ banned: !data.banned })}>
                {data.banned ? "Unblock" : "Block"}
              </button>
            </>
          )}
        </div>
      </section>
      <PostList
        key={data.name}
        query={`sort=new&author=${data.name}`}
        me={me}
        act={act}
        report={report}
      />
    </>
  );
}

function Account({ me, act, setMe }) {
  const [create, setCreate] = useState(false);
  const enter = (fields) =>
    act(
      async () => {
        const key = await passwordKey(fields.name, fields.password);
        return api("POST", create ? "/register" : "/login", {
          name: fields.name,
          key,
        });
      },
      (data) => {
        setMe(data.user);
        window.location.hash = "#/";
      },
    );
  if (!me) {
    return (
      <Form className="card stack" onSubmit={enter}>
        <h2>{create ? "Create an account" : "Sign in"}</h2>
        <input
          name="name"
          placeholder="User name"
          aria-label="User name"
          autoComplete="username"
          pattern="[A-Za-z0-9_]{3,20}"
          title="3 to 20 letters, digits or _"
          required
        />
        <input
          name="password"
          type="password"
          placeholder="Password"
          aria-label="Password"
          autoComplete={create ? "new-password" : "current-password"}
          minLength={create ? 10 : 1}
          required
        />
        {create && (
          <p className="meta">
            At least 10 characters. There is no email, so a lost password cannot
            be reset.
          </p>
        )}
        <button>{create ? "Create account" : "Sign in"}</button>
        <button
          type="button"
          className="link"
          onClick={() => setCreate(!create)}
        >
          {create ? "I have an account" : "Create an account"}
        </button>
      </Form>
    );
  }
  const signOut = () =>
    act(
      () => api("POST", "/logout"),
      () => setMe(null),
    );
  if (me.name.startsWith("guest_")) {
    return (
      <section className="card">
        <h2>You are a guest: {me.name}</h2>
        <p>This account and its posts are removed after one day. To keep your work, sign out and create an account.</p>
        <button onClick={signOut}>Sign out</button>
      </section>
    );
  }
  const remove = (fields) =>
    window.confirm("Delete your account and all your posts?") &&
    act(
      async () =>
        api("DELETE", "/me", {
          key: await passwordKey(me.name, fields.password),
        }),
      () => {
        setMe(null);
        window.location.hash = "#/";
      },
    );
  return (
    <>
      <Form
        className="card stack"
        onSubmit={({ bio }) =>
          act(
            () => api("PUT", "/me", { bio }),
            () => setMe({ ...me, bio }),
            "Saved.",
          )
        }
      >
        <h2>Signed in as {me.name}</h2>
        <textarea
          name="bio"
          aria-label="About you"
          placeholder="About you"
          defaultValue={me.bio}
          maxLength={200}
        />
        <button>Save</button>
        <button type="button" onClick={signOut}>
          Sign out
        </button>
      </Form>
      <Form className="card stack" onSubmit={remove}>
        <h2>Delete account</h2>
        <input
          name="password"
          type="password"
          aria-label="Your password"
          placeholder="Your password"
          required
        />
        <button>Delete my account and posts</button>
      </Form>
    </>
  );
}

function Admin({ act, report }) {
  const [data, error, reload] = useData("/admin/flags", report);
  if (error) return <p>{error}</p>;
  if (!data) return <p>Loading…</p>;
  return (
    <section className="card">
      <h2>Reports</h2>
      <p className="meta">
        Rows written today: {data.usage.writes} of {data.limit}. New accounts:{" "}
        {data.usage.signups}. Database: {Math.round(data.usage.bytes / 1024)}{" "}
        KB.
      </p>
      {data.flags.length === 0 && <p>No reports.</p>}
      {data.flags.map((flag) => (
        <div key={`${flag.kind}-${flag.id}`} className="card">
          <p className="meta">
            {flag.reports} × {flag.kind} by {userLink(flag.author)}
          </p>
          <p className="text">
            <a href={`#/post/${flag.post}`}>{flag.text}</a>
          </p>
          <button
            onClick={() =>
              act(() => api("DELETE", `/${flag.kind}s/${flag.id}`), reload)
            }
          >
            Delete it
          </button>
        </div>
      ))}
    </section>
  );
}

function About() {
  return (
    <section className="card">
      <h2>About</h2>
      <p>
        A small social network about problems, wishes and ideas in a town. It is
        a personal project and not an official service of any town hall.
      </p>
      <p>
        It started at FiiCode 2022, as an unfinished contest entry by a team of
        two, Paul and Catalin. It was rebuilt in 2026.{" "}
        <a href="https://github.com/CatalinButacu/FiiCode2022">Source code</a>
      </p>
      <h2>Your data</h2>
      <p>
        Stored: your user name, a hash of your password, and what you post,
        vote, save and follow. No email, no tracking. A scrambled form of your
        network address limits new accounts and is removed later. One cookie
        keeps you signed in. You can delete your account at any time.
      </p>
      <h2>Rules</h2>
      <p>
        Be kind. Do not post personal data of other people, or anything illegal.
        The admin can delete posts and block accounts.
      </p>
      <h2>Free service</h2>
      <p>
        It runs on a free plan. When a free limit is reached, it turns read-only or pauses.
      </p>
    </section>
  );
}

function App() {
  const [page, id] = useRoute();
  const [me, setMe] = useState(null);
  const [notice, setNotice] = useState("");
  const [limit, setLimit] = useState("");

  const report = useCallback(
    (error) =>
      error.name === PAUSED
        ? setLimit(error.message)
        : setNotice(error.message),
    [],
  );

  // Runs a change, then the follow-up. Errors go to the notice line.
  const act = useCallback(
    async (change, after, done = "") => {
      setNotice("");
      try {
        const data = await change();
        await after?.(data);
        setNotice(done);
      } catch (error) {
        report(error);
      }
    },
    [report],
  );

  useEffect(() => {
    api("GET", "/me").then((data) => {
      setMe(data.user);
      if (data.readonly)
        setLimit(
          "The free plan limit is reached. The site is read-only for now.",
        );
    }, report);
  }, [report]);

  useEffect(() => setNotice(""), [page, id]);

  const shared = { me, act, report };
  return (
    <>
      <header>
        <a className="brand" href="#/">
          Town Square
        </a>
        <nav>
          {me?.role === "admin" && <a href="#/admin">Admin</a>}
          {me && <a href={`#/u/${me.name}`}>Profile</a>}
          <a href="#/account">{me ? "Account" : "Sign in"}</a>
          <a href="#/about">About</a>
        </nav>
      </header>
      <main>
        <p className="meta">Not an official service of any town hall.</p>
        {limit && <p className="card warning">{limit}</p>}
        {notice && (
          <p className="card warning" role="status">
            {notice}
          </p>
        )}
        {page === "post" ? (
          <PostPage key={`${id}-${me?.name}`} id={id} {...shared} />
        ) : page === "u" ? (
          <Profile key={`${id}-${me?.name}`} name={id} {...shared} />
        ) : page === "account" ? (
          <Account {...shared} setMe={setMe} />
        ) : page === "admin" ? (
          <Admin {...shared} />
        ) : page === "about" ? (
          <About />
        ) : (
          <Feed key={me?.name} {...shared} setMe={setMe} />
        )}
      </main>
    </>
  );
}

export default App;
