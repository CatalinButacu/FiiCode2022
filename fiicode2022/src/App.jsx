import { useCallback, useEffect, useState } from "react";
import { PAUSED, api, passwordKey, uploadPhoto } from "./api.js";
import Navbar from "./Components/Navbar.jsx";
import Form from "./Form.jsx";
import LoginPage from "./Login.jsx";

const KINDS = ["Problem", "Wish", "Idea"];
const STATUSES = ["Sent", "Seen", "In progress", "Done"];
const DEMO = 1;
// The same build serves both applications of the brief.
const HALL = window.location.pathname.includes("admin");
const PAUSE_TEXT =
  "The free plan limit is reached. The site is read-only for now.";

const when = (time) =>
  new Date(time).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const userLink = (name) =>
  name ? <a href={`#/u/${name}`}>{name}</a> : <span>deleted account</span>;
const general = (me) => me?.role === "admin";
const takesPart = (me, place) =>
  general(me) || (me?.residence === "approved" && me.place === place);
const moderates = (me, place) =>
  general(me) ||
  (["admin", "moderator"].includes(me?.duty) && me.place === place);
const setsStatus = (me, place) =>
  moderates(me, place) || (me?.duty === "visitor" && place === DEMO);
const inHall = (me) => general(me) || !!me?.duty;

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

const Panel = ({ title, children }) => (
  <section className="panel panel-default">
    {title && (
      <div className="panel-heading">
        <strong>{title}</strong>
      </div>
    )}
    <div className="panel-body">{children}</div>
  </section>
);

function Carousel({ ids }) {
  const [at, setAt] = useState(0);
  const step = (by) => setAt((at + by + ids.length) % ids.length);
  return (
    <div className="carousel-box">
      <img
        src={`/api/media/${ids[at]}`}
        alt={`Photo ${at + 1} of ${ids.length}`}
      />
      {ids.length > 1 && (
        <div className="row-wrap">
          <button
            className="btn btn-default btn-sm"
            aria-label="Previous photo"
            onClick={() => step(-1)}
          >
            ‹
          </button>
          <span>
            {at + 1} / {ids.length}
          </span>
          <button
            className="btn btn-default btn-sm"
            aria-label="Next photo"
            onClick={() => step(1)}
          >
            ›
          </button>
        </div>
      )}
    </div>
  );
}

function PostCard({ post, me, act, after }) {
  const part = takesPart(me, post.place);
  const canDelete =
    me && (me.name === post.author || moderates(me, post.place));
  const vote = (value) =>
    act(
      () =>
        api("PUT", `/posts/${post.id}/vote`, {
          value: post.mine === value ? 0 : value,
        }),
      after,
    );
  const button = "btn btn-default btn-sm";
  return (
    <article className="panel panel-default">
      <div className="panel-body post">
        <div className="votes">
          <button
            className={`${button}${post.mine === 1 ? " active" : ""}`}
            aria-label="Vote for"
            aria-pressed={post.mine === 1}
            disabled={!part}
            onClick={() => vote(1)}
          >
            ▲
          </button>
          <strong>{post.score}</strong>
          <button
            className={`${button}${post.mine === -1 ? " active" : ""}`}
            aria-label="Vote against"
            aria-pressed={post.mine === -1}
            disabled={!part}
            onClick={() => vote(-1)}
          >
            ▼
          </button>
        </div>
        <div className="content">
          <p className="text-muted small">
            <span className="label label-default">{post.status}</span>{" "}
            {post.kind} · {userLink(post.author)} · {when(post.created)}
          </p>
          <h4>
            <a href={`#/post/${post.id}`}>{post.title}</a>
          </h4>
          <p className="text">{post.text}</p>
          {post.photos && <Carousel ids={String(post.photos).split(",")} />}
          <div className="row-wrap">
            <a href={`#/post/${post.id}`}>
              <i className="fa fa-comment-o"></i> {post.comments} comments
            </a>
            {me && (
              <button
                className={button}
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
                {post.favourite ? "★ Favourite" : "☆ Favourite"}
              </button>
            )}
            {part && (
              <button
                className={button}
                onClick={() =>
                  act(
                    () => api("POST", "/flags", { kind: "post", id: post.id }),
                    after,
                    "Reported to the town hall.",
                  )
                }
              >
                Report
              </button>
            )}
            {canDelete && (
              <button
                className={button}
                onClick={() =>
                  window.confirm("Delete this post?") &&
                  act(() => api("DELETE", `/posts/${post.id}`), after)
                }
              >
                Delete
              </button>
            )}
            {setsStatus(me, post.place) && (
              <select
                className="form-control input-sm"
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
      <div className="row-wrap">
        {page > 0 && (
          <button className="btn btn-default" onClick={() => setPage(page - 1)}>
            Previous page
          </button>
        )}
        {data.more && (
          <button className="btn btn-default" onClick={() => setPage(page + 1)}>
            Next page
          </button>
        )}
      </div>
    </>
  );
}

function PlaceSelect({ places, value, onChange }) {
  return (
    <select
      className="form-control"
      aria-label="Town"
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {places.map((place) => (
        <option key={place.id} value={place.id}>
          {place.name}
        </option>
      ))}
    </select>
  );
}

function NewPost({ me, act, onDone }) {
  const guest = me.name.startsWith("guest_");
  const send = (fields, form) => {
    const files = [...(form.elements.photos?.files ?? [])].slice(0, 3);
    return act(
      async () => {
        const { id } = await api("POST", "/posts", {
          kind: fields.kind,
          title: fields.title,
          text: fields.text,
        });
        // The post is saved. A photo that fails is reported, and the others go on.
        const failed = [];
        for (const file of files)
          await uploadPhoto(id, file).catch((error) =>
            failed.push(error.message),
          );
        return failed;
      },
      (failed) => {
        form.reset();
        onDone();
        if (failed.length)
          throw new Error(`The post is published. ${failed[0]}`);
      },
    );
  };
  return (
    <Panel title={`New post in ${me.placeName}`}>
      <Form className="stack" onSubmit={send}>
        <select name="kind" className="form-control" aria-label="Kind">
          {KINDS.map((kind) => (
            <option key={kind}>{kind}</option>
          ))}
        </select>
        <input
          name="title"
          className="form-control"
          placeholder="Title"
          aria-label="Title"
          maxLength={80}
          required
        />
        <textarea
          name="text"
          className="form-control"
          placeholder="What happens, and where?"
          aria-label="Description"
          maxLength={600}
          required
        />
        {guest ? (
          <p className="text-muted small">Guests cannot add photos.</p>
        ) : (
          <label className="small">
            Photos, at most 3{" "}
            <input type="file" name="photos" accept="image/*" multiple />
          </label>
        )}
        <button className="btn btn-primary">Publish</button>
      </Form>
    </Panel>
  );
}

function Residence({ me, act, refresh }) {
  if (me.residence === "approved") return null;
  return (
    <Panel title="Confirm that you live here">
      {me.residence === "rejected" && (
        <p className="text-danger">
          The town hall did not accept your address. You can send it again.
        </p>
      )}
      {me.residence === "pending" && me.asked ? (
        <p>
          Sent. The town hall of {me.placeName} must approve it before you can
          post, vote or comment.
        </p>
      ) : (
        <Form
          className="stack"
          onSubmit={({ statement }) =>
            act(
              () => api("PUT", "/me/residence", { statement }),
              refresh,
              "Sent to the town hall.",
            )
          }
        >
          <p>
            Write your street in {me.placeName}. No number and no documents. It
            is deleted after the town hall decides.
          </p>
          <input
            name="statement"
            className="form-control"
            aria-label="Your street"
            placeholder="Your street"
            maxLength={120}
            required
          />
          <button className="btn btn-primary">Send</button>
        </Form>
      )}
    </Panel>
  );
}

function Feed({ view, me, places, search, act, report, refresh, guest }) {
  const [sort, setSort] = useState("top");
  const [place, setPlace] = useState(me?.place ?? DEMO);
  const [version, setVersion] = useState(0);
  const query = new URLSearchParams({ sort, place });
  if (view === "work") query.set("view", "work");
  if (view === "favourites") query.set("feed", "favourites");
  if (search) query.set("q", search);
  return (
    <>
      {!me && view === "" && (
        <Panel title="Report. Vote. Solve.">
          <ol>
            <li>
              Citizens post a problem, a wish or an idea about their town, with
              photos.
            </li>
            <li>Neighbours vote and comment.</li>
            <li>
              The town hall answers and sets the status: Sent, Seen, In
              progress, Done.
            </li>
          </ol>
          <div className="row-wrap">
            <button
              className="btn btn-primary"
              onClick={() => guest("citizen")}
            >
              Try as citizen
            </button>
            <button className="btn btn-default" onClick={() => guest("hall")}>
              Try as town hall
            </button>
            <a href="#/login">Sign up or login</a>
          </div>
          <p className="text-muted small">
            A guest needs no password, plays in Demo Town and is removed after a
            day.
          </p>
        </Panel>
      )}
      {me && <Residence me={me} act={act} refresh={refresh} />}
      {me && view === "" && me.residence === "approved" && (
        <NewPost
          me={me}
          act={act}
          onDone={() => {
            setSort("new");
            setPlace(me.place);
            setVersion((v) => v + 1);
          }}
        />
      )}
      <div className="row-wrap">
        {view !== "favourites" && (
          <PlaceSelect places={places} value={place} onChange={setPlace} />
        )}
        <select
          className="form-control"
          aria-label="Sort by"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="top">Most votes</option>
          <option value="new">Newest</option>
        </select>
        {search && <span>Search: {search}</span>}
      </div>
      <PostList
        key={`${query}-${version}`}
        query={query}
        me={me}
        act={act}
        report={report}
      />
    </>
  );
}

function CommentForm({ label, onSubmit }) {
  return (
    <Form onSubmit={onSubmit}>
      <div className="row-wrap">
        <input
          name="text"
          className="form-control"
          aria-label={label}
          placeholder={label}
          maxLength={300}
          required
        />
        <button className="btn btn-primary">Send</button>
      </div>
    </Form>
  );
}

function Comments({ all, parent, me, act, post, reload }) {
  const [open, setOpen] = useState(null);
  const part = takesPart(me, post.place);
  const answer = (id) => (fields, form) =>
    act(
      () =>
        api("POST", `/posts/${post.id}/comments`, {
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
            <p className="text-muted small">
              {userLink(c.author)}{" "}
              {c.duty && c.duty !== "visitor" && (
                <span className="label label-info">Town hall</span>
              )}{" "}
              · {when(c.created)}
            </p>
            <p className="text">{c.text || <em>Comment removed</em>}</p>
            {me && c.text && (
              <div className="row-wrap">
                {part && (
                  <button
                    className="btn btn-link btn-xs"
                    onClick={() => setOpen(open === c.id ? null : c.id)}
                  >
                    Reply
                  </button>
                )}
                {part && (
                  <button
                    className="btn btn-link btn-xs"
                    onClick={() =>
                      act(
                        () =>
                          api("POST", "/flags", { kind: "comment", id: c.id }),
                        reload,
                        "Reported to the town hall.",
                      )
                    }
                  >
                    Report
                  </button>
                )}
                {(me.name === c.author || moderates(me, post.place)) && (
                  <button
                    className="btn btn-link btn-xs"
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
      {takesPart(me, data.post.place) && (
        <CommentForm label="Write a comment" onSubmit={send} />
      )}
      <Comments
        all={data.comments}
        parent={null}
        me={me}
        act={act}
        post={data.post}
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
  return (
    <>
      <Panel title={data.name}>
        <p className="text-muted">
          {data.placeName}
          {data.duty &&
            data.duty !== "visitor" &&
            ` · town hall ${data.duty}`}{" "}
          · {data.followers} followers · follows {data.following}
        </p>
        <p className="text">{data.bio}</p>
        {me && me.name !== data.name && (
          <button
            className="btn btn-default"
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
      </Panel>
      <PostList
        key={data.name}
        query={new URLSearchParams({ sort: "new", author: data.name })}
        me={me}
        act={act}
        report={report}
      />
    </>
  );
}

function Account({ me, act, refresh, signOut }) {
  if (me.name.startsWith("guest_")) {
    return (
      <Panel title={`You are a guest: ${me.name}`}>
        <p>
          This account and its posts are removed after a day. To keep your work,
          logout and sign up.
        </p>
        <button className="btn btn-default" onClick={signOut}>
          Logout
        </button>
      </Panel>
    );
  }
  const remove = (fields) =>
    window.confirm("Delete your account and all your posts?") &&
    act(
      async () =>
        api("DELETE", "/me", {
          key: await passwordKey(me.name, fields.password),
        }),
      () => window.location.assign("./"),
    );
  return (
    <>
      <Residence me={me} act={act} refresh={refresh} />
      <Panel title={`Signed in as ${me.name}, ${me.placeName}`}>
        <Form
          className="stack"
          onSubmit={({ bio }) =>
            act(() => api("PUT", "/me", { bio }), refresh, "Saved.")
          }
        >
          <textarea
            name="bio"
            className="form-control"
            aria-label="About you"
            placeholder="About you"
            defaultValue={me.bio}
            maxLength={200}
          />
          <button className="btn btn-primary">Save</button>
        </Form>
      </Panel>
      <Panel title="Delete account">
        <Form className="stack" onSubmit={remove}>
          <input
            name="password"
            type="password"
            className="form-control"
            aria-label="Your password"
            placeholder="Your password"
            required
          />
          <button className="btn btn-danger">
            Delete my account and posts
          </button>
        </Form>
      </Panel>
    </>
  );
}

// ---- Town hall --------------------------------------------------------------

function NameForm({ label, button, onName }) {
  return (
    <Form
      onSubmit={async ({ name }, form) => {
        await onName(name.trim());
        form.reset();
      }}
    >
      <div className="row-wrap">
        <input
          name="name"
          className="form-control"
          aria-label={label}
          placeholder={label}
          maxLength={20}
          required
        />
        <button className="btn btn-default">{button}</button>
      </div>
    </Form>
  );
}

function Residents({ data, me, act, reload }) {
  const decide = (name, decision) =>
    act(() => api("PUT", `/hall/residents/${name}`, { decision }), reload);
  return (
    <Panel title="Registration requests">
      {data.residents.length === 0 && <p>No requests.</p>}
      {data.residents.map((person) => (
        <div key={person.name} className="row-wrap">
          <strong>{person.name}</strong>
          <span>{person.statement || "no address yet"}</span>
          {data.canManage && (
            <>
              <button
                className="btn btn-success btn-sm"
                onClick={() => decide(person.name, "approved")}
              >
                Approve
              </button>
              <button
                className="btn btn-default btn-sm"
                onClick={() => decide(person.name, "rejected")}
              >
                Reject
              </button>
            </>
          )}
        </div>
      ))}
      {me.duty === "visitor" && (
        <p className="text-muted small">
          A guest can look. The admin of the town approves.
        </p>
      )}
    </Panel>
  );
}

function Team({ data, act, reload }) {
  const moderator = (name, on) =>
    act(() => api("PUT", `/hall/moderators/${name}`, { on }), reload, "Saved.");
  const block = (name, on) =>
    act(
      () => api("PUT", `/hall/blocked/${name}`, { on }),
      reload,
      on ? "Blocked." : "Unblocked.",
    );
  return (
    <>
      <Panel title="Town hall team">
        {data.team.length === 0 && <p>Nobody yet.</p>}
        {data.team.map((person) => (
          <div key={person.name} className="row-wrap">
            {userLink(person.name)}{" "}
            <span className="label label-info">{person.duty}</span>
            {data.canManage && person.duty === "moderator" && (
              <button
                className="btn btn-default btn-sm"
                onClick={() => moderator(person.name, false)}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        {data.canManage && (
          <NameForm
            label="User name of a new moderator"
            button="Add moderator"
            onName={(name) => moderator(name, true)}
          />
        )}
      </Panel>
      {data.canManage && (
        <Panel title="Block an account">
          <NameForm
            label="User name to block"
            button="Block"
            onName={(name) => block(name, true)}
          />
          <NameForm
            label="User name to unblock"
            button="Unblock"
            onName={(name) => block(name, false)}
          />
        </Panel>
      )}
    </>
  );
}

function Reports({ data, me, act, reload }) {
  return (
    <Panel title="Reports from citizens">
      {data.flags.length === 0 && <p>No reports.</p>}
      {data.flags.map((flag) => (
        <div key={`${flag.kind}-${flag.id}`} className="well well-sm">
          <p className="small">
            {flag.reports} × {flag.kind} by {userLink(flag.author)}
          </p>
          <p className="text">
            <a href={`#/post/${flag.post}`}>{flag.text}</a>
          </p>
          {moderates(me, data.place) && (
            <button
              className="btn btn-danger btn-sm"
              onClick={() =>
                act(() => api("DELETE", `/${flag.kind}s/${flag.id}`), reload)
              }
            >
              Delete it
            </button>
          )}
        </div>
      ))}
      {data.usage && (
        <p className="text-muted small">
          Free plan today: {data.usage.writes} of {data.limit} rows written,{" "}
          {data.usage.signups} new accounts, database{" "}
          {Math.round(data.usage.bytes / 1024)} KB.
        </p>
      )}
    </Panel>
  );
}

function Places({ places, act, reload }) {
  const [place, setPlace] = useState(places[0]?.id ?? DEMO);
  return (
    <>
      <Panel title="Admin of a place">
        <div className="row-wrap">
          <PlaceSelect places={places} value={place} onChange={setPlace} />
        </div>
        <NameForm
          label="User name of the admin"
          button="Make admin"
          onName={(name) =>
            act(
              () => api("PUT", "/hall/admin", { name, place }),
              null,
              "Saved. Each place has one admin.",
            )
          }
        />
      </Panel>
      <Panel title="New place">
        <Form
          onSubmit={(fields, form) =>
            act(
              () => api("POST", "/hall/places", fields),
              () => {
                form.reset();
                return reload();
              },
              "Added.",
            )
          }
        >
          <div className="row-wrap">
            <input
              name="name"
              className="form-control"
              aria-label="Place name"
              placeholder="Name"
              maxLength={40}
              required
            />
            <select
              name="kind"
              className="form-control"
              aria-label="Kind of place"
            >
              <option value="county">County</option>
              <option value="town">Town</option>
              <option value="commune">Commune</option>
            </select>
            <button className="btn btn-default">Add</button>
          </div>
        </Form>
      </Panel>
    </>
  );
}

function Hall({
  view,
  me,
  places,
  place,
  setPlace,
  hall,
  act,
  report,
  reloadHall,
  reloadPlaces,
}) {
  if (!hall) return <p>Loading…</p>;
  const shared = { data: hall, me, act, reload: reloadHall };
  return (
    <>
      {general(me) && view !== "places" && (
        <div className="row-wrap">
          <PlaceSelect places={places} value={place} onChange={setPlace} />
        </div>
      )}
      {view === "residents" ? (
        <Residents {...shared} />
      ) : view === "team" ? (
        <Team {...shared} />
      ) : view === "reports" ? (
        <Reports {...shared} />
      ) : view === "places" && general(me) ? (
        <Places places={places} act={act} reload={reloadPlaces} />
      ) : (
        <>
          {view === "" && (
            <div className="row-wrap">
              {STATUSES.map((status) => (
                <span key={status} className="well well-sm">
                  {status}:{" "}
                  <strong>
                    {hall.status.find((s) => s.status === status)?.n ?? 0}
                  </strong>
                </span>
              ))}
            </div>
          )}
          <PostList
            key={`${view}-${place}-${JSON.stringify(hall.status)}`}
            query={
              new URLSearchParams({
                sort: "new",
                place,
                ...(view === "work" && { view: "work" }),
              })
            }
            me={me}
            act={act}
            report={report}
          />
        </>
      )}
    </>
  );
}

function About() {
  return (
    <Panel title="About">
      <p>
        A platform where citizens report problems to their town hall. It is a
        personal project and not an official service of any town hall.
      </p>
      <p>
        It started at FiiCode 2022, Web and Mobile round, by a team of two, Paul
        and Catalin. It was finished in 2026.{" "}
        <a href="https://github.com/CatalinButacu/FiiCode2022">
          Source code and contest brief
        </a>
      </p>
      <h4>Your data</h4>
      <p>
        Stored: your user name, a hash of your password, your town, and what you
        post, vote and save. Your street is deleted after the town hall decides.
        No email and no tracking. A scrambled form of your network address
        limits new accounts. One cookie keeps you signed in. You can delete your
        account.
      </p>
      <h4>Rules</h4>
      <p>
        Be kind. Do not post personal data of other people, faces or number
        plates in photos, or anything illegal. The town hall can delete posts
        and block accounts.
      </p>
    </Panel>
  );
}

function App() {
  const [view, id] = useRoute();
  const [me, setMe] = useState(undefined);
  const [places, setPlaces] = useState([]);
  const [hallPlace, setHallPlace] = useState(null);
  const [hall, setHall] = useState(null);
  const [search, setSearch] = useState("");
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

  const refresh = useCallback(
    () =>
      api("GET", "/me").then(
        (data) => {
          setMe(data.user);
          if (data.readonly) setLimit(PAUSE_TEXT);
        },
        (error) => {
          setMe(null);
          report(error);
        },
      ),
    [report],
  );
  const reloadPlaces = useCallback(
    () => api("GET", "/places").then((data) => setPlaces(data.places), report),
    [report],
  );

  const place = hallPlace ?? me?.place ?? DEMO;
  const reloadHall = useCallback(
    () => api("GET", `/hall?place=${place}`).then(setHall, report),
    [place, report],
  );

  useEffect(() => {
    refresh();
    reloadPlaces();
  }, [refresh, reloadPlaces]);
  useEffect(() => setNotice(""), [view, id]);
  const staff = HALL && inHall(me);
  useEffect(() => {
    if (staff) reloadHall();
  }, [staff, view, reloadHall]);

  const onUser = (user, as) => {
    setMe(user);
    if (as === "hall" && !HALL) window.location.assign("./admin.html");
    else window.location.hash = "#/";
  };
  const guest = (as) =>
    act(
      () => api("POST", "/guest", { as }),
      (data) => onUser(data.user, as),
    );
  const signOut = () =>
    act(
      () => api("POST", "/logout"),
      () => window.location.assign("./"),
    );
  const onSearch = (text) => {
    setSearch(text.trim());
    window.location.hash = "#/";
  };

  if (me === undefined) return <p className="page">{limit || "Loading…"}</p>;
  if (view === "login" || (view === "account" && !me)) {
    return (
      <LoginPage
        places={places}
        act={act}
        onUser={onUser}
        notice={notice || limit}
      />
    );
  }

  const shared = { me, act, report };
  let body;
  if (view === "post")
    body = <PostPage key={`${id}-${me?.name}`} id={id} {...shared} />;
  else if (view === "u")
    body = <Profile key={`${id}-${me?.name}`} name={id} {...shared} />;
  else if (view === "account")
    body = <Account me={me} act={act} refresh={refresh} signOut={signOut} />;
  else if (view === "about") body = <About />;
  else if (HALL) {
    body = inHall(me) ? (
      <Hall
        view={view}
        me={me}
        places={places}
        place={place}
        setPlace={setHallPlace}
        hall={hall}
        act={act}
        report={report}
        reloadHall={reloadHall}
        reloadPlaces={reloadPlaces}
      />
    ) : (
      <Panel title="Town hall panel">
        <p>Only the team of a town hall can enter.</p>
        <div className="row-wrap">
          <button className="btn btn-primary" onClick={() => guest("hall")}>
            Look around as a guest
          </button>
          <a href="#/login">Login</a>
        </div>
      </Panel>
    );
  } else {
    const feed = view === "work" || (view === "favourites" && me) ? view : "";
    body = (
      <Feed
        key={`${feed}-${me?.name}`}
        view={feed}
        places={places}
        search={search}
        refresh={refresh}
        guest={guest}
        {...shared}
      />
    );
  }

  return (
    <>
      <Navbar
        hall={HALL}
        route={view === "new" ? "" : view}
        me={me}
        counts={
          hall && {
            residents: hall.residents.length,
            reports: hall.flags.length,
          }
        }
        onSearch={onSearch}
        onSignOut={signOut}
      />
      <main className="page">
        <p className="motto">
          {HALL ? "Town hall panel" : "Report. Vote. Solve."} Not an official
          service of any town hall.
        </p>
        {limit && <p className="alert alert-warning">{limit}</p>}
        {notice && (
          <p className="alert alert-info" role="status">
            {notice}
          </p>
        )}
        {body}
      </main>
    </>
  );
}

export default App;
