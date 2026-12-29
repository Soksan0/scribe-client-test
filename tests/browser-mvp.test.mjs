// Tests for the browser version of Scribe (site/scribe-core.js) on the synthetic sample.
// Run with: node --test tests/browser-mvp.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  parseDelimited, toDelimited, loadDataset, defaultSettings, analyze, groupFindings,
  buildOutput, cleanedText, changeLogCsv, rScript, wordToNumber, readDate,
} from "../site/scribe-core.js";

const SAMPLE = readFileSync(new URL("../site/sample-survey.csv", import.meta.url), "utf8");
const load = () => loadDataset(SAMPLE, "sample-survey.csv");
const kinds = (findings, kind) => findings.filter((f) => f.kind === kind);
const cell = (findings, kind, row, column) => findings.find((f) => f.kind === kind && f.row === row && f.column === column);
const acceptAll = (findings) => Object.fromEntries(findings.filter((f) => f.fixable).map((f) => [f.id, "accepted"]));

test("parser handles quotes, doubled quotes, newlines in quotes and CRLF", () => {
  const rows = parseDelimited('a,b,c\r\n"x, y","say ""hi""","line\nbreak"\r\n1,,3\r\n');
  assert.deepEqual(rows, [["a", "b", "c"], ["x, y", 'say "hi"', "line\nbreak"], ["1", "", "3"]]);
  assert.deepEqual(parseDelimited(toDelimited(rows)), rows);
  assert.deepEqual(parseDelimited("\uFEFFa\tb\n1\t2", "\t"), [["a", "b"], ["1", "2"]]);
});

test("loads the sample and detects delimiter and columns", () => {
  const ds = load();
  assert.equal(ds.delimiter, ",");
  assert.equal(ds.header.length, 12);
  assert.equal(ds.records.length, 44);
  const tsv = loadDataset("id\tage\nP1\t30\n", "x.tsv");
  assert.equal(tsv.delimiter, "\t");
});

test("guesses the ID column and Likert and age ranges", () => {
  const ds = load();
  const s = defaultSettings(ds);
  assert.equal(ds.header[s.idColumn], "participant_id");
  assert.deepEqual(s.ranges.Q1, { min: 1, max: 5 });
  assert.deepEqual(s.ranges.age, { min: 0, max: 120 });
});

test("profiles columns with a type and missing count", () => {
  const { profile } = analyze(load());
  assert.equal(profile.rows, 42);
  assert.equal(profile.metadataRows, 2);
  const byName = Object.fromEntries(profile.columns.map((c) => [c.name, c]));
  assert.equal(byName.age.type, "number");
  assert.equal(byName.gender.type, "category");
  assert.equal(byName.start_date.type, "date");
  assert.equal(byName.age.missing, 2);
});

test("finds every seeded problem with row and column", () => {
  const { findings } = analyze(load());
  assert.deepEqual(kinds(findings, "qualtrics_meta").map((f) => f.row), [2, 3]);
  assert.deepEqual(kinds(findings, "exact_duplicate").map((f) => f.row), [32]);
  const dupId = kinds(findings, "duplicate_id");
  assert.equal(dupId.length, 1);
  assert.equal(dupId[0].before, "P017");
  assert.deepEqual(dupId[0].rows, [20, 35]);

  assert.ok(cell(findings, "missing_code", 5, "age"), "age -1");
  assert.ok(cell(findings, "missing_code", 8, "age"), "age N/A");
  assert.ok(cell(findings, "missing_code", 9, "Q3"), "Q3 99");
  assert.ok(cell(findings, "missing_code", 12, "Q2"), "Q2 nan");
  assert.equal(cell(findings, "word_number", 6, "age").after, "40");
  assert.equal(cell(findings, "word_number", 24, "age").after, "27");
  assert.ok(cell(findings, "not_number", 27, "age"));
  assert.ok(cell(findings, "out_of_range", 7, "age"), "age 212");
  assert.ok(cell(findings, "out_of_range", 10, "Q1"), "Q1 6");
  assert.ok(cell(findings, "out_of_range", 11, "Q4"), "Q4 0");
  assert.equal(cell(findings, "whitespace", 15, "gender").after, "Male");
  assert.equal(cell(findings, "case_variant", 13, "gender").after, "Female");
  assert.equal(cell(findings, "short_form", 14, "gender").after, "Female");
  assert.equal(cell(findings, "short_form", 25, "gender").after, "Male");
  assert.equal(cell(findings, "case_variant", 18, "consent").after, "Yes");
  assert.equal(cell(findings, "date_fix", 19, "start_date").after, "2025-03-14");
  assert.equal(cell(findings, "date_fix", 21, "start_date").after, "2025-03-14");
  assert.ok(cell(findings, "bad_date", 22, "start_date"), "ambiguous date");
  assert.ok(cell(findings, "bad_date", 23, "start_date"), "30 February");
  assert.ok(cell(findings, "bad_date", 28, "start_date"), "unreadable date");
  for (const f of findings) {
    assert.ok(f.reason && f.reason.length > 5, `reason for ${f.id}`);
    assert.equal(f.fixable, f.after !== null || ["qualtrics_meta", "exact_duplicate"].includes(f.kind), f.id);
  }
});

test("does not flag clean values", () => {
  const { findings } = analyze(load());
  // Row 4 (P001) has no problems.
  assert.equal(findings.filter((f) => f.row === 4).length, 0);
  assert.equal(findings.filter((f) => f.column === "ResponseId").length, 0);
});

test("review-only groups never propose a change", () => {
  const groups = groupFindings(analyze(load()).findings);
  for (const g of groups.filter((x) => x.mode === "review")) {
    for (const f of g.items) assert.equal(f.after, null, f.id);
  }
});

test("with no decisions the output equals the original", () => {
  const ds = load();
  const { findings } = analyze(ds);
  const out = buildOutput(ds, findings, {});
  assert.equal(out.changed, 0);
  assert.deepEqual(out.rows, ds.records);
  assert.equal(cleanedText(ds, out), toDelimited([ds.header, ...ds.records]));
});

test("accepted fixes are applied and the original stays untouched", () => {
  const ds = load();
  const before = JSON.stringify(ds.records);
  const { findings } = analyze(ds);
  const out = buildOutput(ds, findings, acceptAll(findings));
  assert.equal(JSON.stringify(ds.records), before, "original records unchanged");
  assert.equal(out.rows.length, 41); // 44 minus 2 Qualtrics rows and 1 duplicate
  const cleaned = loadDataset(cleanedText(ds, out), "c.csv");
  const p = (id) => cleaned.records.filter((r) => r[1] === id);
  assert.equal(p("P002")[0][2], "");        // -1 -> blank
  assert.equal(p("P003")[0][2], "40");      // forty -> 40
  assert.equal(p("P004")[0][2], "212");     // review only, unchanged
  assert.equal(p("P011")[0][3], "Female");  // F -> Female
  assert.equal(p("P012")[0][3], "Male");    // "Male " -> Male
  assert.equal(p("P016")[0][11], "2025-03-14");
  assert.equal(p("P019")[0][11], "03/04/2025"); // ambiguous, unchanged
  assert.equal(p("P027").length, 1);        // exact duplicate removed
  assert.equal(p("P017").length, 2);        // duplicate ID only flagged
  assert.ok(!cleaned.records.some((r) => r.some((v) => v.includes("ImportId"))));

  // Second pass finds nothing left to fix.
  const again = analyze(cleaned).findings.filter((f) => f.fixable);
  assert.deepEqual(again.map((f) => f.kind), []);
});

test("rejected and undone decisions leave cells as they were", () => {
  const ds = load();
  const { findings } = analyze(ds);
  const word = cell(findings, "word_number", 6, "age");
  const dec = new Map([[word.id, "rejected"]]);
  let out = buildOutput(ds, findings, dec);
  assert.equal(out.rows[word.rowIndex][word.col], "forty");
  dec.set(word.id, "accepted");
  out = buildOutput(ds, findings, dec);
  assert.equal(out.rows[word.rowIndex][word.col], "40");
  dec.delete(word.id);
  out = buildOutput(ds, findings, dec);
  assert.equal(out.rows[word.rowIndex][word.col], "forty");
});

test("change log records row, column, old and new value, rule and decision", () => {
  const ds = load();
  const { findings } = analyze(ds);
  const word = cell(findings, "word_number", 6, "age");
  const out = buildOutput(ds, findings, { [word.id]: "accepted" });
  const log = parseDelimited(changeLogCsv(out));
  assert.deepEqual(log[0], ["row", "column", "old_value", "new_value", "rule", "decision", "reason"]);
  assert.equal(log.length - 1, findings.length);
  const line = log.find((r) => r[0] === "6" && r[1] === "age");
  assert.deepEqual(line.slice(0, 6), ["6", "age", "forty", "40", "Numbers written as words", "accepted"]);
  assert.ok(log.some((r) => r[5] === "review only"));
  assert.ok(log.some((r) => r[5] === "not decided"));
});

test("changing a range re-runs the checks", () => {
  const ds = load();
  const s = defaultSettings(ds);
  s.ranges.age = { min: 18, max: 30 };
  const { findings } = analyze(ds, s);
  assert.ok(kinds(findings, "out_of_range").filter((f) => f.column === "age").length > 5);
  s.idColumn = null;
  assert.equal(kinds(analyze(ds, s).findings, "duplicate_id").length, 0);
});

test("R script lists only accepted changes and removed rows", () => {
  const ds = load();
  const { findings } = analyze(ds);
  const word = cell(findings, "word_number", 6, "age");
  const dup = kinds(findings, "exact_duplicate")[0];
  const out = buildOutput(ds, findings, { [word.id]: "accepted", [dup.id]: "accepted" });
  const r = rScript(ds, out, { fingerprint: "abc123", date: "2026-01-01" });
  assert.match(r, /read\.csv\("sample-survey\.csv"/);
  assert.match(r, /df\[\["age"\]\]\[5\] <- "40"/);
  assert.match(r, /df <- df\[-c\(31\), \]/);
  assert.equal((r.match(/<- /g) || []).length, 3); // read, one cell, one row removal
});

test("word numbers and dates", () => {
  assert.equal(wordToNumber("forty"), 40);
  assert.equal(wordToNumber("Twenty-Seven"), 27);
  assert.equal(wordToNumber("one hundred"), 100);
  assert.equal(wordToNumber("lots"), null);
  assert.equal(readDate("2025-03-14").status, "ok");
  assert.equal(readDate("2025-03-14 09:30:00").status, "ok");
  assert.equal(readDate("2025-3-4").iso, "2025-03-04");
  assert.equal(readDate("14/03/2025").iso, "2025-03-14");
  assert.equal(readDate("03/14/2025").iso, "2025-03-14");
  assert.equal(readDate("14 March 2025").iso, "2025-03-14");
  assert.equal(readDate("March 14, 2025").iso, "2025-03-14");
  assert.equal(readDate("03/04/2025").status, "ambiguous");
  assert.equal(readDate("2025-02-30").status, "invalid");
  assert.equal(readDate("00/04/2025").status, "invalid");
});
