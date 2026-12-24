import { useEffect, useState } from "react";
import {
  KINDS,
  STATUSES,
  addComment,
  addReport,
  isFresh,
  load,
  sampleReports,
  save,
  score,
  setStatus,
  sortReports,
  toggleFavourite,
  vote,
} from "./store.js";
import "./Demo.css";

function ReplyForm({ label, onSend }) {
  const [text, setText] = useState("");
  const send = (event) => {
    event.preventDefault();
    onSend(text);
    setText("");
  };
  return (
    <form className="reply" onSubmit={send}>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={label}
        placeholder={label}
        maxLength={300}
      />
      <button>Send</button>
    </form>
  );
}

function Thread({ comments, onReply }) {
  const [open, setOpen] = useState(null);
  return (
    <ul className="thread">
      {comments.map((comment) => (
        <li key={comment.id}>
          <p>{comment.text}</p>
          <button
            type="button"
            className="link"
            onClick={() => setOpen(open === comment.id ? null : comment.id)}
          >
            Reply
          </button>
          {open === comment.id && (
            <ReplyForm
              label="Your reply"
              onSend={(text) => {
                onReply(comment.id, text);
                setOpen(null);
              }}
            />
          )}
          <Thread comments={comment.replies} onReply={onReply} />
        </li>
      ))}
    </ul>
  );
}

function Report({ report, admin, fresh, apply }) {
  return (
    <article className="report">
      <div className="votes">
        <button
          type="button"
          aria-label="Vote for"
          aria-pressed={report.mine === 1}
          onClick={() => apply(vote, report.id, 1)}
        >
          ▲
        </button>
        <strong>{score(report)}</strong>
        <button
          type="button"
          aria-label="Vote against"
          aria-pressed={report.mine === -1}
          onClick={() => apply(vote, report.id, -1)}
        >
          ▼
        </button>
      </div>
      <div className="content">
        <p className="meta">
          {report.kind} · {report.status}
          {fresh && " · New"}
        </p>
        <h2>{report.title}</h2>
        <p>{report.text}</p>
        {admin ? (
          <label>
            Status{" "}
            <select
              value={report.status}
              onChange={(e) => apply(setStatus, report.id, e.target.value)}
            >
              {STATUSES.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
        ) : (
          <button
            type="button"
            aria-pressed={report.favourite}
            onClick={() => apply(toggleFavourite, report.id)}
          >
            {report.favourite ? "★ Favourite" : "☆ Add to favourites"}
          </button>
        )}
        <details>
          <summary>Comments</summary>
          <Thread
            comments={report.comments}
            onReply={(parent, text) =>
              apply(addComment, report.id, parent, text, Date.now())
            }
          />
          <ReplyForm
            label="Write a comment"
            onSend={(text) =>
              apply(addComment, report.id, null, text, Date.now())
            }
          />
        </details>
      </div>
    </article>
  );
}

function NewReport({ onSend }) {
  const empty = { kind: KINDS[0], title: "", text: "" };
  const [draft, setDraft] = useState(empty);
  const set = (field) => (event) =>
    setDraft({ ...draft, [field]: event.target.value });
  const send = (event) => {
    event.preventDefault();
    onSend(draft);
    setDraft(empty);
  };
  return (
    <form className="new-report" onSubmit={send}>
      <h2>Report a problem or a wish</h2>
      <select value={draft.kind} onChange={set("kind")} aria-label="Kind">
        {KINDS.map((kind) => (
          <option key={kind}>{kind}</option>
        ))}
      </select>
      <input
        value={draft.title}
        onChange={set("title")}
        placeholder="Title"
        aria-label="Title"
        maxLength={80}
        required
      />
      <textarea
        value={draft.text}
        onChange={set("text")}
        placeholder="What happens, and where?"
        aria-label="Description"
        maxLength={600}
        required
      />
      <button>Send report</button>
    </form>
  );
}

const VIEWS = {
  all: () => true,
  favourites: (report) => report.favourite,
  active: (report) =>
    report.status === "In progress" || report.status === "Done",
};

function Demo() {
  const [reports, setReports] = useState(() =>
    load(window.localStorage, Date.now()),
  );
  const [admin, setAdmin] = useState(false);
  const [by, setBy] = useState("votes");
  const [view, setView] = useState("all");
  useEffect(() => save(window.localStorage, reports), [reports]);

  const apply = (change, ...args) =>
    setReports((current) => change(current, ...args));
  const now = Date.now();
  const shown = sortReports(reports.filter(VIEWS[view]), by, now);

  return (
    <main className="demo">
      <header>
        <a href="./index.html">← About this project</a>
        <h1>Town hall reports</h1>
        <p className="note">
          Demo rebuilt in 2026. Everything stays in your browser and nothing is
          sent.
        </p>
        <div className="bar">
          <button
            type="button"
            aria-pressed={!admin}
            onClick={() => {
              setAdmin(false);
              setView("all");
            }}
          >
            Citizen
          </button>
          <button
            type="button"
            aria-pressed={admin}
            onClick={() => {
              setAdmin(true);
              setView("all");
            }}
          >
            Town hall
          </button>
          <label>
            Sort by{" "}
            <select value={by} onChange={(e) => setBy(e.target.value)}>
              <option value="votes">Votes</option>
              <option value="date">Date</option>
            </select>
          </label>
          <label>
            Show{" "}
            <select value={view} onChange={(e) => setView(e.target.value)}>
              <option value="all">All reports</option>
              {admin ? (
                <option value="active">In progress and done</option>
              ) : (
                <option value="favourites">Favourites</option>
              )}
            </select>
          </label>
        </div>
      </header>
      {!admin && (
        <NewReport onSend={(draft) => apply(addReport, draft, Date.now())} />
      )}
      {shown.length === 0 && <p>No reports here yet.</p>}
      {shown.map((report) => (
        <Report
          key={report.id}
          report={report}
          admin={admin}
          fresh={isFresh(report, now)}
          apply={apply}
        />
      ))}
      <button
        type="button"
        onClick={() => setReports(sampleReports(Date.now()))}
      >
        Reset sample data
      </button>
    </main>
  );
}

export default Demo;
