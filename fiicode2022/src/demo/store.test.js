import assert from "node:assert/strict";
import test from "node:test";
import {
  addComment,
  addReport,
  load,
  sampleReports,
  save,
  score,
  setStatus,
  sortReports,
  toggleFavourite,
  vote,
} from "./store.js";

const NOW = 1_800_000_000_000;
const ids = (reports) => reports.map((report) => report.id);
const get = (reports, id) => reports.find((report) => report.id === id);
const memory = (start) => {
  const data = new Map(start);
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
};

test("sort by date puts the newest first", () => {
  assert.deepEqual(ids(sortReports(sampleReports(NOW), "date", NOW)), [
    "s4",
    "s2",
    "s1",
    "s3",
  ]);
});

test("sort by votes keeps a new report on top, then the highest score", () => {
  assert.deepEqual(ids(sortReports(sampleReports(NOW), "votes", NOW)), [
    "s4",
    "s1",
    "s2",
    "s3",
  ]);
});

test("a vote counts once and the same vote takes it back", () => {
  let reports = vote(sampleReports(NOW), "s2", 1);
  assert.equal(score(get(reports, "s2")), 22);
  reports = vote(reports, "s2", -1);
  assert.equal(score(get(reports, "s2")), 20);
  reports = vote(reports, "s2", -1);
  assert.equal(score(get(reports, "s2")), 21);
});

test("a new report needs a title and a text, and starts as Sent", () => {
  const start = sampleReports(NOW);
  assert.equal(
    addReport(start, { kind: "Wish", title: " ", text: "x" }, NOW),
    start,
  );
  const [first] = addReport(
    start,
    { kind: "Wish", title: " Trees ", text: "More shade." },
    NOW,
  );
  assert.equal(first.title, "Trees");
  assert.equal(first.status, "Sent");
});

test("comments can be answered at any depth", () => {
  const reports = addComment(
    sampleReports(NOW),
    "s1",
    "c2",
    "Reported again.",
    NOW,
  );
  assert.equal(
    get(reports, "s1").comments[0].replies[0].replies[0].text,
    "Reported again.",
  );
  assert.equal(
    get(addComment(reports, "s1", null, "New thread", NOW + 1), "s1").comments
      .length,
    2,
  );
});

test("status accepts only the known values", () => {
  const start = sampleReports(NOW);
  assert.equal(get(setStatus(start, "s4", "Done"), "s4").status, "Done");
  assert.equal(setStatus(start, "s4", "Lost"), start);
});

test("saved data comes back, and damaged data falls back to the samples", () => {
  const storage = memory();
  save(storage, toggleFavourite(sampleReports(NOW), "s3"));
  assert.equal(get(load(storage, NOW), "s3").favourite, true);
  assert.equal(load(memory([["town-hall-demo-v1", "{broken"]]), NOW).length, 4);
});
