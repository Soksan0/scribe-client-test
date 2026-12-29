// Scribe core: reading, checking and rebuilding a data file.
// Plain JavaScript with no dependencies. Works as a browser ES module and in Node.
// Nothing here changes the original data: every function returns new values.

// ---------- Reading and writing delimited text ----------

export function detectDelimiter(text, fileName = "") {
  if (/\.tsv$|\.tab$/i.test(fileName)) return "\t";
  const counts = { ",": 0, "\t": 0, ";": 0 };
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === "\n" || ch === "\r")) break;
    else if (!inQuotes && ch in counts) counts[ch]++;
  }
  let best = ",";
  for (const d of ["\t", ";"]) if (counts[d] > counts[best]) best = d;
  return best;
}

// Parses CSV/TSV text into an array of rows (arrays of strings).
// Handles quoted fields, doubled quotes, and newlines inside quotes.
export function parseDelimited(text, delimiter = ",") {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === "") { inQuotes = true; i++; continue; }
    if (ch === delimiter) { row.push(field); field = ""; i++; continue; }
    if (ch === "\r" || ch === "\n") {
      row.push(field); rows.push(row); row = []; field = "";
      if (ch === "\r" && text[i + 1] === "\n") i++;
      i++; continue;
    }
    field += ch; i++;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  // Drop completely empty lines (for example a trailing newline).
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

function quoteField(value, delimiter) {
  const v = value == null ? "" : String(value);
  if (v.includes(delimiter) || v.includes('"') || v.includes("\n") || v.includes("\r") || /^\s|\s$/.test(v)) {
    return '"' + v.replace(/"/g, '""') + '"';
  }
  return v;
}

export function toDelimited(rows, delimiter = ",") {
  return rows.map((r) => r.map((v) => quoteField(v, delimiter)).join(delimiter)).join("\n") + "\n";
}

// ---------- Loading ----------

export function loadDataset(text, fileName = "data.csv") {
  const delimiter = detectDelimiter(text, fileName);
  const all = parseDelimited(text, delimiter);
  if (all.length === 0) throw new Error("This file looks empty.");
  const header = all[0].map((h) => h.trim());
  if (header.every((h) => h === "")) throw new Error("The first row has no column names.");
  return { fileName, delimiter, header, records: all.slice(1) };
}

// Spreadsheet row number for a record: the header is row 1.
export const rowNumber = (recordIndex) => recordIndex + 2;

// ---------- Value helpers ----------

export const MISSING_WORDS = ["na", "n/a", "nan", "null", "missing", ".", "-", "#n/a", "not applicable"];
export const DEFAULT_MISSING_CODES = [-1, -99, -999, 99, 999];

const isMissingWord = (v) => MISSING_WORDS.includes(String(v).trim().toLowerCase());
const NUMBER_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
export const isNumeric = (v) => NUMBER_RE.test(String(v).trim());
const formatRange = (r) => `${r.min ?? "any"} to ${r.max ?? "any"}`;

const SMALL = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

// "forty" -> 40, "twenty-seven" -> 27, "one hundred" -> 100. Anything else -> null.
export function wordToNumber(value) {
  const s = String(value).trim().toLowerCase().replace(/\s+/g, " ");
  if (s === "one hundred" || s === "a hundred") return 100;
  if (SMALL.includes(s)) return SMALL.indexOf(s);
  const m = s.match(/^([a-z]+)(?:[- ]([a-z]+))?$/);
  if (!m) return null;
  const t = TENS.indexOf(m[1]);
  if (t < 2) return null;
  if (!m[2]) return t * 10;
  const u = SMALL.indexOf(m[2]);
  return u >= 1 && u <= 9 ? t * 10 + u : null;
}

// ---------- Dates ----------

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n) => String(n).padStart(2, "0");
function validDate(y, m, d) {
  if (m < 1 || m > 12 || d < 1) return false;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= days;
}

// Returns { status: "ok" | "fix" | "ambiguous" | "invalid", iso?, note? }
export function readDate(value) {
  const s = String(value).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})([ T]\d{1,2}:\d{2}(:\d{2})?)?$/);
  if (m) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    if (!validDate(y, mo, d)) return { status: "invalid", note: "This date does not exist on the calendar." };
    const iso = `${y}-${pad(mo)}-${pad(d)}${m[4] || ""}`;
    return iso === s ? { status: "ok", iso } : { status: "fix", iso, note: "Written without leading zeros." };
  }
  m = s.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (m) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    if (!validDate(y, mo, d)) return { status: "invalid", note: "This date does not exist on the calendar." };
    return { status: "fix", iso: `${y}-${pad(mo)}-${pad(d)}`, note: "Year first, so the order is clear." };
  }
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) {
    const [a, b, y] = [+m[1], +m[2], +m[3]];
    let d, mo, note;
    if (a < 1 || b < 1) return { status: "invalid", note: "This date does not exist on the calendar." };
    if (a > 12 && b <= 12) { d = a; mo = b; note = `${a} cannot be a month, so this is day/month/year.`; }
    else if (b > 12 && a <= 12) { d = b; mo = a; note = `${b} cannot be a month, so this is month/day/year.`; }
    else if (a === b) { d = a; mo = b; note = "Day and month are the same number."; }
    else return { status: "ambiguous", note: `This could be ${a} ${MONTH_NAMES[b - 1]} or ${b} ${MONTH_NAMES[a - 1]}. Only you can tell which.` };
    if (!validDate(y, mo, d)) return { status: "invalid", note: "This date does not exist on the calendar." };
    return { status: "fix", iso: `${y}-${pad(mo)}-${pad(d)}`, note };
  }
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/) || null;
  let parts = m ? { d: +m[1], mon: m[2], y: +m[3] } : null;
  if (!parts) {
    m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
    if (m) parts = { d: +m[2], mon: m[1], y: +m[3] };
  }
  if (parts) {
    const mo = MONTHS.indexOf(parts.mon.slice(0, 3).toLowerCase()) + 1;
    if (mo > 0 && validDate(parts.y, mo, parts.d)) {
      return { status: "fix", iso: `${parts.y}-${pad(mo)}-${pad(parts.d)}`, note: "The month is written out, so the order is clear." };
    }
  }
  return { status: "invalid", note: "This is not a date Scribe can read." };
}

// ---------- Rules ----------

// Each kind of problem, in the order it is shown. "fix" kinds propose a change;
// "review" kinds only flag the cell and never change it.
export const KINDS = {
  qualtrics_meta: { title: "Extra Qualtrics header rows", mode: "fix", level: "row",
    about: "Qualtrics exports add rows with the question wording and import codes under the column names. They are not answers, so they should not be analysed." },
  exact_duplicate: { title: "Rows that appear twice", mode: "fix", level: "row",
    about: "These rows are identical to an earlier row in every column. The fix removes the later copy and keeps the first." },
  duplicate_id: { title: "The same participant ID used more than once", mode: "review", level: "row",
    about: "These rows share an ID but have different answers. Scribe can't know which one is right, so nothing is changed. Check your records." },
  ragged_row: { title: "Rows with the wrong number of cells", mode: "review", level: "row",
    about: "These rows have more or fewer cells than there are columns. The file may have a stray comma. Nothing is changed." },
  missing_code: { title: "Codes that mean \"no answer\"", mode: "fix",
    about: "Values like -1, 99 or \"N/A\" usually mean the person skipped the question. Statistics software reads -1 and 99 as real numbers, which skews averages. The fix leaves the cell blank." },
  whitespace: { title: "Extra spaces", mode: "fix",
    about: "A space before or after a value makes \"Male \" and \"Male\" count as two different answers. The fix removes the spaces." },
  case_variant: { title: "Same answer, different capitals", mode: "fix",
    about: "\"female\" and \"Female\" are the same answer, but software counts them separately. The fix uses the spelling most people in this column used." },
  short_form: { title: "Possible short forms", mode: "fix",
    about: "A single letter that matches the start of exactly one answer in this column, such as \"F\" for \"Female\". Check these before accepting." },
  word_number: { title: "Numbers written as words", mode: "fix",
    about: "This column holds numbers, but someone typed a word. The fix writes it as a number." },
  not_number: { title: "Text in a number column", mode: "review",
    about: "This column holds numbers, but these cells hold text Scribe can't turn into a number. Nothing is changed." },
  out_of_range: { title: "Values outside the allowed range", mode: "review",
    about: "These numbers fall outside the range you allow for the column. They may be typing mistakes. Nothing is changed; you can adjust the range below." },
  date_fix: { title: "Dates written a different way", mode: "fix",
    about: "These dates are clear but written differently from the rest. The fix writes them as year-month-day (2025-03-14)." },
  bad_date: { title: "Dates that need a look", mode: "review",
    about: "These dates are impossible, unreadable, or could be read two ways. Nothing is changed." },
};
export const KIND_ORDER = Object.keys(KINDS);

// Order in which accepted cell fixes are applied when the output is rebuilt.
const APPLY_ORDER = ["whitespace", "missing_code", "word_number", "case_variant", "short_form", "date_fix"];

function guessIdColumn(header, records) {
  const unique = (c) => {
    const vals = records.map((r) => (r[c] ?? "").trim()).filter(Boolean);
    return vals.length ? new Set(vals).size / vals.length : 0;
  };
  const byName = (re) => header.findIndex((h) => re.test(h));
  for (const re of [/participant|subject|^pid$|^p_?id$/i, /^(response_?id|id)$/i, /(^|_)id$/i]) {
    const c = byName(re);
    if (c >= 0) return c;
  }
  const c = header.findIndex((_, i) => unique(i) > 0.9);
  return c >= 0 ? c : null;
}

function findMetadataRows(records) {
  const meta = new Set();
  records.slice(0, 3).forEach((r, i) => {
    if (r.some((v) => /^\s*\{\s*"ImportId"\s*:/i.test(v))) {
      meta.add(i);
      if (i === 1 && !meta.has(0)) meta.add(0); // question-text row sits just above
    }
  });
  return meta;
}

// Infers a type for each column from the answer rows (metadata rows excluded).
function inferColumns(header, records, skip) {
  return header.map((name, c) => {
    const vals = [];
    records.forEach((r, i) => { if (!skip.has(i)) vals.push(r[c] ?? ""); });
    const filled = vals.map((v) => v.trim()).filter((v) => v !== "" && !isMissingWord(v));
    const n = filled.length || 1;
    const numeric = filled.filter(isNumeric).length + filled.filter((v) => wordToNumber(v) !== null).length;
    const dates = filled.filter((v) => readDate(v).status !== "invalid").length;
    const distinct = new Set(filled.map((v) => v.toLowerCase())).size;
    let type = "text";
    if (filled.length === 0) type = "empty";
    else if (numeric / n >= 0.8) type = "number";
    else if (dates / n >= 0.6 || (/date|time/i.test(name) && dates / n >= 0.4)) type = "date";
    else if (distinct <= 15 && distinct / n <= 0.5) type = "category";
    return { name, index: c, type };
  });
}

function guessRange(col, records, skip, codes) {
  const nums = [];
  records.forEach((r, i) => {
    if (skip.has(i)) return;
    const v = (r[col.index] ?? "").trim();
    if (isNumeric(v) && !codes.includes(Number(v))) nums.push(Number(v));
  });
  if (/(^|_)age($|_)/i.test(col.name)) return { min: 0, max: 120 };
  if (nums.length < 5 || !nums.every(Number.isInteger)) return { min: null, max: null };
  const share = (lo, hi) => nums.filter((x) => x >= lo && x <= hi).length / nums.length;
  if (share(1, 5) >= 0.9) return { min: 1, max: 5 };
  if (share(1, 7) >= 0.9) return { min: 1, max: 7 };
  return { min: null, max: null };
}

// Settings a person can change: ID column, missing codes, and range per number column.
export function defaultSettings(dataset) {
  const skip = findMetadataRows(dataset.records);
  const cols = inferColumns(dataset.header, dataset.records, skip);
  const ranges = {};
  for (const col of cols) {
    if (col.type === "number") ranges[col.name] = guessRange(col, dataset.records, skip, DEFAULT_MISSING_CODES);
  }
  return {
    idColumn: guessIdColumn(dataset.header, dataset.records.filter((_, i) => !skip.has(i))),
    missingCodes: [...DEFAULT_MISSING_CODES],
    ranges,
  };
}

function canonicalLabel(variants) {
  // variants: Map of spelling -> count. Most common wins; ties prefer a capital first letter.
  return [...variants.entries()].sort((a, b) =>
    b[1] - a[1] || (/^[A-Z]/.test(b[0]) - /^[A-Z]/.test(a[0])) || a[0].localeCompare(b[0]))[0][0];
}

// Runs every check. Returns { columns, profile, findings }.
export function analyze(dataset, settings = defaultSettings(dataset)) {
  const { header, records } = dataset;
  const meta = findMetadataRows(records);
  const columns = inferColumns(header, records, meta);
  const codes = settings.missingCodes || [];
  const findings = [];
  const add = (f) => findings.push({ ...f, id: `${f.kind}:${f.rowIndex}:${f.col ?? "row"}`, row: rowNumber(f.rowIndex) });
  const answerRows = records.map((_, i) => i).filter((i) => !meta.has(i));

  // Row-level checks
  for (const i of meta) {
    add({ kind: "qualtrics_meta", rowIndex: i, col: null, column: null, before: records[i].slice(0, 3).join(", ") + " ...", after: null,
      reason: i === 0 || !records[i].some((v) => /ImportId/.test(v)) ? "This row repeats the question wording." : "This row holds Qualtrics import codes." });
  }
  const seen = new Map();
  const exactDupes = new Set();
  for (const i of answerRows) {
    const key = records[i].join("\u0001");
    if (seen.has(key)) {
      exactDupes.add(i);
      add({ kind: "exact_duplicate", rowIndex: i, col: null, column: null, before: records[i].slice(0, 3).join(", ") + " ...", after: null,
        reason: `Same as row ${rowNumber(seen.get(key))} in every column.`, rows: [rowNumber(seen.get(key)), rowNumber(i)] });
    } else seen.set(key, i);
  }
  for (const i of answerRows) {
    if (records[i].length !== header.length) {
      add({ kind: "ragged_row", rowIndex: i, col: null, column: null, before: `${records[i].length} cells`, after: null,
        reason: `This row has ${records[i].length} cells; the file has ${header.length} columns.` });
    }
  }
  if (settings.idColumn != null && header[settings.idColumn] !== undefined) {
    const idc = settings.idColumn;
    const groups = new Map();
    for (const i of answerRows) {
      if (exactDupes.has(i)) continue;
      const id = (records[i][idc] ?? "").trim();
      if (!id || isMissingWord(id)) continue;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(i);
    }
    for (const [id, rows] of groups) {
      if (rows.length < 2) continue;
      const nums = rows.map(rowNumber);
      const differing = header.filter((_, c) => new Set(rows.map((i) => (records[i][c] ?? "").trim())).size > 1);
      add({ kind: "duplicate_id", rowIndex: rows[0], col: idc, column: header[idc], before: id, after: null, rows: nums,
        reason: `${header[idc]} ${id} is in rows ${nums.join(" and ")}. They differ in: ${differing.join(", ") || "spacing only"}.` });
    }
  }

  // Cell-level checks
  const missingCount = header.map(() => 0);
  for (const col of columns) {
    const c = col.index;
    const range = settings.ranges?.[col.name] || { min: null, max: null };
    const hasRange = range.min != null || range.max != null;
    const inRange = (x) => (range.min == null || x >= range.min) && (range.max == null || x <= range.max);
    // Values that are not missing codes, used to judge codes when no range is set.
    const plainNums = [];
    if (col.type === "number") {
      for (const i of answerRows) {
        const v = (records[i][c] ?? "").trim();
        if (isNumeric(v) && !codes.includes(Number(v))) plainNums.push(Number(v));
      }
    }
    const lo = Math.min(...plainNums), hi = Math.max(...plainNums);
    const categoryCounts = new Map(); // lower-case key -> Map(spelling -> count)

    for (const i of answerRows) {
      const raw = records[i][c] ?? "";
      const v = raw.trim();
      const base = { rowIndex: i, col: c, column: col.name, before: raw };
      if (v !== raw && v !== "") add({ ...base, kind: "whitespace", after: v, reason: "Has a space at the start or end." });
      if (v === "") { missingCount[c]++; continue; }
      if (isMissingWord(v)) {
        missingCount[c]++;
        add({ ...base, kind: "missing_code", after: "", reason: `"${v}" means no answer.` });
        continue;
      }
      if (col.type === "number") {
        if (isNumeric(v)) {
          const x = Number(v);
          if (codes.includes(x) && plainNums.length && (hasRange ? !inRange(x) : x < lo || x > hi)) {
            missingCount[c]++;
            add({ ...base, kind: "missing_code", after: "",
              reason: hasRange ? `${v} is a common code for no answer, and it is outside the allowed range (${formatRange(range)}).`
                : `${v} is a common code for no answer, and every other value in this column is between ${lo} and ${hi}.` });
          } else if (hasRange && !inRange(x)) {
            add({ ...base, kind: "out_of_range", after: null, reason: `${v} is outside the allowed range (${formatRange(range)}).` });
          }
        } else {
          const w = wordToNumber(v);
          if (w !== null) {
            const note = hasRange && !inRange(w) ? ` Note: ${w} is outside the allowed range.` : "";
            add({ ...base, kind: "word_number", after: String(w), reason: `"${v}" written as a number is ${w}.${note}` });
          } else {
            add({ ...base, kind: "not_number", after: null, reason: `"${v}" is not a number.` });
          }
        }
      } else if (col.type === "date") {
        const d = readDate(v);
        if (d.status === "fix") add({ ...base, kind: "date_fix", after: d.iso, reason: d.note });
        else if (d.status !== "ok") add({ ...base, kind: "bad_date", after: null, reason: d.note });
      } else if (col.type === "category" && c !== settings.idColumn) {
        const k = v.toLowerCase();
        if (!categoryCounts.has(k)) categoryCounts.set(k, new Map());
        const m = categoryCounts.get(k);
        m.set(v, (m.get(v) || 0) + 1);
      }
    }

    if (col.type === "category" && c !== settings.idColumn) {
      const canon = new Map();
      for (const [k, variants] of categoryCounts) canon.set(k, canonicalLabel(variants));
      const counts = new Map([...categoryCounts].map(([k, m]) => [k, [...m.values()].reduce((a, b) => a + b, 0)]));
      for (const i of answerRows) {
        const raw = records[i][c] ?? "";
        const v = raw.trim();
        if (!v || isMissingWord(v)) continue;
        const k = v.toLowerCase();
        const base = { rowIndex: i, col: c, column: col.name, before: raw };
        if (k.length === 1) {
          const matches = [...canon.keys()].filter((key) => key.length > 1 && key.startsWith(k));
          if (matches.length === 1 && counts.get(matches[0]) >= 2) {
            const target = canon.get(matches[0]);
            add({ ...base, kind: "short_form", after: target, reason: `"${v}" may be short for "${target}", the only answer here starting with "${v}".` });
            continue;
          }
        }
        const target = canon.get(k);
        if (target !== v) {
          add({ ...base, kind: "case_variant", after: target, reason: `${categoryCounts.get(k).get(target)} other rows write this as "${target}".` });
        }
      }
    }
  }

  findings.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.rowIndex - b.rowIndex || (a.col ?? -1) - (b.col ?? -1));
  for (const f of findings) f.fixable = KINDS[f.kind].mode === "fix";

  const profile = {
    rows: answerRows.length,
    totalRows: records.length,
    metadataRows: meta.size,
    columns: columns.map((col) => ({ ...col, missing: missingCount[col.index],
      issues: findings.filter((f) => f.col === col.index).length })),
  };
  return { columns, profile, findings };
}

// Groups findings by kind, in display order.
export function groupFindings(findings) {
  return KIND_ORDER.map((kind) => ({ kind, ...KINDS[kind], items: findings.filter((f) => f.kind === kind) }))
    .filter((g) => g.items.length);
}

// ---------- Rebuilding the output ----------

// decisions: object or Map of finding id -> "accepted" | "rejected" | "checked".
// Builds the cleaned table from the untouched original plus accepted fixes only.
export function buildOutput(dataset, findings, decisions) {
  const get = (id) => (decisions instanceof Map ? decisions.get(id) : decisions[id]);
  const rows = dataset.records.map((r) => [...r]);
  const removed = new Set();
  const log = [];
  const byKind = (k) => findings.filter((f) => f.kind === k);

  for (const kind of APPLY_ORDER) {
    for (const f of byKind(kind)) {
      const decision = get(f.id);
      const current = rows[f.rowIndex][f.col] ?? "";
      if (decision === "accepted") {
        const next = kind === "whitespace" ? current.trim() : f.after;
        rows[f.rowIndex][f.col] = next;
        log.push(logEntry(f, current, next, "accepted"));
      } else {
        log.push(logEntry(f, current, current, decision === "rejected" ? "rejected" : "not decided"));
      }
    }
  }
  for (const f of findings.filter((x) => KINDS[x.kind].level === "row" && x.fixable)) {
    const decision = get(f.id);
    if (decision === "accepted") removed.add(f.rowIndex);
    log.push(logEntry(f, "row kept", decision === "accepted" ? "row removed" : "row kept",
      decision === "accepted" ? "accepted" : decision === "rejected" ? "rejected" : "not decided"));
  }
  for (const f of findings.filter((x) => !x.fixable)) {
    const cell = f.col != null && KINDS[f.kind].level !== "row" ? dataset.records[f.rowIndex][f.col] ?? "" : f.before;
    log.push(logEntry(f, cell, cell, get(f.id) === "checked" ? "review only, checked" : "review only"));
  }
  log.sort((a, b) => a.row - b.row || a.colIndex - b.colIndex || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));

  const outRows = rows.filter((_, i) => !removed.has(i));
  return {
    header: dataset.header,
    rows: outRows,
    removedRows: [...removed].sort((a, b) => a - b),
    log,
    changed: log.filter((e) => e.decision === "accepted").length,
  };
}

function logEntry(f, oldValue, newValue, decision) {
  return { row: f.row, colIndex: f.col ?? -1, column: f.column ?? "(whole row)", old_value: oldValue, new_value: newValue,
    rule: KINDS[f.kind].title, kind: f.kind, decision, reason: f.reason };
}

export function cleanedText(dataset, output) {
  return toDelimited([output.header, ...output.rows], dataset.delimiter);
}

export function changeLogCsv(output) {
  const cols = ["row", "column", "old_value", "new_value", "rule", "decision", "reason"];
  return toDelimited([cols, ...output.log.map((e) => cols.map((c) => e[c]))], ",");
}

const rString = (v) => '"' + String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t") + '"';

// An R script that rebuilds the cleaned file from the original, using only accepted changes.
export function rScript(dataset, output, { fingerprint = "", date = new Date().toISOString().slice(0, 10) } = {}) {
  const sep = dataset.delimiter === "\t" ? "\\t" : dataset.delimiter;
  const lines = [
    "# Rebuilds the cleaned file from the original, applying only the changes accepted in Scribe.",
    `# Original file: ${dataset.fileName}`,
    fingerprint ? `# SHA-256 of the original: ${fingerprint}` : null,
    `# Made on ${date}. Row numbers are spreadsheet rows in the original (the header is row 1).`,
    "",
    `df <- read.csv(${rString(dataset.fileName)}, sep = "${sep}", colClasses = "character",`,
    "               check.names = FALSE, na.strings = character(0), strip.white = FALSE,",
    "               encoding = \"UTF-8\")",
    "",
  ].filter((l) => l !== null);
  const cellChanges = output.log.filter((e) => e.decision === "accepted" && e.colIndex >= 0);
  if (cellChanges.length) lines.push("# Cell changes");
  for (const e of cellChanges) {
    const value = e.kind === "missing_code" ? "NA" : rString(e.new_value);
    lines.push(`df[[${rString(e.column)}]][${e.row - 1}] <- ${value}  # ${e.rule}: was ${rString(e.old_value)}`);
  }
  if (output.removedRows.length) {
    lines.push("", "# Rows removed (spreadsheet rows " + output.removedRows.map(rowNumber).join(", ") + ")");
    lines.push(`df <- df[-c(${output.removedRows.map((i) => i + 1).join(", ")}), ]`);
  }
  const outName = dataset.fileName.replace(/(\.[^.]+)?$/, "-cleaned$1");
  lines.push("", `write.table(df, ${rString(outName)}, sep = "${sep}", row.names = FALSE, na = "",`,
    '            qmethod = "double", fileEncoding = "UTF-8")', "");
  return lines.join("\n");
}
