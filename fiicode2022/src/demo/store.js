// Report data for the demo. Pure functions, so they run in the browser and in tests.

export const STATUSES = ["Sent", "Seen", "In progress", "Done"];
export const KINDS = ["Problem", "Wish"];

const KEY = "town-hall-demo-v1";
const HOUR = 3600 * 1000;
export const FRESH_HOURS = 48;

export function sampleReports(now) {
  const report = (
    id,
    kind,
    title,
    text,
    hoursAgo,
    votes,
    status,
    comments = [],
  ) => ({
    id,
    kind,
    title,
    text,
    created: now - hoursAgo * HOUR,
    votes,
    mine: 0,
    favourite: false,
    status,
    comments,
  });
  return [
    report(
      "s1",
      "Problem",
      "Street light is out",
      "The light next to the bus stop has been dark for a week.",
      200,
      34,
      "In progress",
      [
        {
          id: "c1",
          text: "I saw it too. The crossing is hard to see at night.",
          replies: [{ id: "c2", text: "Same here.", replies: [] }],
        },
      ],
    ),
    report(
      "s2",
      "Wish",
      "Bike racks near the library",
      "There is no safe place to leave a bike.",
      90,
      21,
      "Seen",
    ),
    report(
      "s3",
      "Problem",
      "Broken bench in the park",
      "One bench near the fountain has a loose board.",
      400,
      8,
      "Done",
    ),
    report(
      "s4",
      "Problem",
      "Water leak on the pavement",
      "Water comes up between the stones after noon.",
      5,
      3,
      "Sent",
    ),
  ];
}

export function score(report) {
  return report.votes + report.mine;
}

export function isFresh(report, now) {
  return now - report.created < FRESH_HOURS * HOUR;
}

// Sorting by votes keeps new reports on top, so that they get a chance to be seen.
export function sortReports(reports, by, now) {
  const newest = (a, b) => b.created - a.created;
  if (by !== "votes") return [...reports].sort(newest);
  return [...reports].sort(
    (a, b) =>
      Number(isFresh(b, now)) - Number(isFresh(a, now)) ||
      score(b) - score(a) ||
      newest(a, b),
  );
}

export function addReport(reports, { kind, title, text }, now) {
  if (!title.trim() || !text.trim()) return reports;
  const report = {
    id: `r${now}-${reports.length}`,
    kind,
    title: title.trim(),
    text: text.trim(),
    created: now,
    votes: 0,
    mine: 0,
    favourite: false,
    status: STATUSES[0],
    comments: [],
  };
  return [report, ...reports];
}

function change(reports, id, update) {
  return reports.map((report) => (report.id === id ? update(report) : report));
}

// One vote for each visitor: the same vote again takes it back.
export function vote(reports, id, value) {
  return change(reports, id, (report) => ({
    ...report,
    mine: report.mine === value ? 0 : value,
  }));
}

export function toggleFavourite(reports, id) {
  return change(reports, id, (report) => ({
    ...report,
    favourite: !report.favourite,
  }));
}

export function setStatus(reports, id, status) {
  if (!STATUSES.includes(status)) return reports;
  return change(reports, id, (report) => ({ ...report, status }));
}

function addReply(comments, parentId, comment) {
  return comments.map((item) =>
    item.id === parentId
      ? { ...item, replies: [...item.replies, comment] }
      : { ...item, replies: addReply(item.replies, parentId, comment) },
  );
}

// Without a parent the comment starts a new thread.
export function addComment(reports, id, parentId, text, now) {
  if (!text.trim()) return reports;
  const comment = { id: `c${now}`, text: text.trim(), replies: [] };
  return change(reports, id, (report) => ({
    ...report,
    comments: parentId
      ? addReply(report.comments, parentId, comment)
      : [...report.comments, comment],
  }));
}

export function load(storage, now) {
  try {
    const saved = JSON.parse(storage.getItem(KEY));
    if (
      Array.isArray(saved) &&
      saved.every((r) => r && r.id && Array.isArray(r.comments))
    )
      return saved;
  } catch {
    // Damaged or blocked storage: start again from the sample data.
  }
  return sampleReports(now);
}

export function save(storage, reports) {
  try {
    storage.setItem(KEY, JSON.stringify(reports));
  } catch {
    // A full or blocked storage only means that changes are lost on reload.
  }
}
