// Scribe page: connects the checks in scribe-core.js to the page.
// Everything happens in this browser tab. No file is sent anywhere.
import {
  loadDataset, defaultSettings, analyze, groupFindings, buildOutput,
  cleanedText, changeLogCsv, rScript, rowNumber, KINDS,
} from "./scribe-core.js";

const $ = (id) => document.getElementById(id);
const ITEMS_SHOWN = 25;
const MAX_BYTES = 50 * 1024 * 1024;

const state = {
  dataset: null,
  settings: null,
  analysis: null,
  decisions: new Map(), // finding id -> "accepted" | "rejected" | "checked"
  fingerprint: "",
  expanded: new Set(),
};

// ---------- Loading ----------

function setStatus(text, isError = false) {
  const el = $("load-status");
  el.textContent = text;
  el.classList.toggle("error", isError);
}

async function sha256(buffer) {
  if (!globalThis.crypto?.subtle) return "";
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function decode(buffer) {
  const text = new TextDecoder("utf-8").decode(buffer);
  // Files saved by older Excel versions are often Windows-1252, not UTF-8.
  if (text.includes("\uFFFD")) {
    try { return new TextDecoder("windows-1252").decode(buffer); } catch { /* keep UTF-8 */ }
  }
  return text;
}

async function loadBuffer(buffer, fileName) {
  try {
    const dataset = loadDataset(decode(buffer), fileName);
    if (dataset.records.length === 0) throw new Error("This file has column names but no rows.");
    state.dataset = dataset;
    state.settings = defaultSettings(dataset);
    state.decisions = new Map();
    state.expanded = new Set();
    state.fingerprint = await sha256(buffer);
    setStatus("");
    runChecks();
    $("loaded").hidden = false;
    $("dropzone").hidden = true;
    renderSettings();
    $("step-review").hidden = false;
    $("step-download").hidden = false;
    setStep("review");
    $("review-title").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    $("review-title").setAttribute("tabindex", "-1");
    $("review-title").focus({ preventScroll: true });
  } catch (err) {
    setStatus(err.message || "Scribe couldn't read this file.", true);
  }
}

async function loadFile(file) {
  if (!file) return;
  if (/\.(xlsx?|sav|dta|rds|rdata)$/i.test(file.name)) {
    setStatus("This page reads CSV and TSV files. In Excel, choose File > Save As > CSV UTF-8, then load that file. The full app reads Excel, SPSS, Stata and R files.", true);
    return;
  }
  if (file.size > MAX_BYTES) {
    setStatus("This file is over 50 MB, which is too large for the browser version. The full app can handle it.", true);
    return;
  }
  setStatus(`Reading ${file.name}...`);
  await loadBuffer(await file.arrayBuffer(), file.name);
}

async function loadSample() {
  setStatus("Loading the sample...");
  try {
    const res = await fetch("sample-survey.csv");
    if (!res.ok) throw new Error();
    await loadBuffer(await res.arrayBuffer(), "sample-survey.csv");
  } catch {
    setStatus("The sample file couldn't be loaded. If you opened this page straight from your disk, use a local web server instead.", true);
  }
}

function resetAll() {
  Object.assign(state, { dataset: null, settings: null, analysis: null, decisions: new Map(), fingerprint: "" });
  $("loaded").hidden = true;
  $("dropzone").hidden = false;
  $("step-review").hidden = true;
  $("step-download").hidden = true;
  $("file").value = "";
  setStatus("");
  setStep("load");
  $("choose").focus();
}

function setStep(step) {
  for (const s of ["load", "review", "download"]) {
    const li = $(`nav-${s}`);
    if (s === step) li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
    li.classList.toggle("done", (step === "review" && s === "load") || (step === "download" && s !== "download"));
  }
}

// ---------- Settings and profile ----------

function runChecks() {
  state.analysis = analyze(state.dataset, state.settings);
  renderSummary();
  renderReview();
  renderDownload();
}

const TYPE_LABEL = { number: "Numbers", date: "Dates", category: "Categories", text: "Text", empty: "Empty" };

function renderSettings() {
  const { dataset, settings, analysis } = state;
  const select = $("id-column");
  select.replaceChildren(new Option("None", ""), ...dataset.header.map((h, i) => new Option(h || `Column ${i + 1}`, String(i))));
  select.value = settings.idColumn == null ? "" : String(settings.idColumn);
  $("codes").value = settings.missingCodes.join(", ");

  const body = $("profile-body");
  body.replaceChildren();
  for (const col of analysis.profile.columns) {
    const tr = document.createElement("tr");
    const name = document.createElement("th");
    name.scope = "row";
    name.textContent = col.name || `Column ${col.index + 1}`;
    const type = document.createElement("td");
    type.textContent = TYPE_LABEL[col.type] || col.type;
    const missing = document.createElement("td");
    missing.textContent = String(col.missing);
    const range = document.createElement("td");
    if (col.type === "number") {
      const r = settings.ranges[col.name] || { min: null, max: null };
      range.className = "range";
      range.append(rangeInput(col, "min", r.min), document.createTextNode(" to "), rangeInput(col, "max", r.max));
    } else {
      range.textContent = "Not used";
      range.className = "muted";
    }
    tr.append(name, type, missing, range);
    body.append(tr);
  }
}

function rangeInput(col, which, value) {
  const input = document.createElement("input");
  input.type = "number";
  input.step = "any";
  input.inputMode = "decimal";
  input.value = value ?? "";
  input.placeholder = "any";
  input.dataset.column = col.name;
  input.dataset.which = which;
  input.setAttribute("aria-label", `${which === "min" ? "Lowest" : "Highest"} allowed value for ${col.name}`);
  return input;
}

function renderSummary() {
  const { profile } = state.analysis;
  const meta = profile.metadataRows ? `, plus ${profile.metadataRows} Qualtrics header rows` : "";
  $("file-summary").innerHTML = "";
  const strong = document.createElement("strong");
  strong.textContent = state.dataset.fileName;
  $("file-summary").append(strong, document.createTextNode(
    ` has ${profile.rows} ${profile.rows === 1 ? "row" : "rows"} of answers${meta} and ${profile.columns.length} columns.`));
}

// ---------- Review ----------

const show = (v) => {
  if (v === "") return { text: "blank", blank: true };
  return { text: String(v).replace(/^ +| +$/g, (m) => "\u2423".repeat(m.length)), blank: false };
};

function valueChip(value, cls, srLabel) {
  const span = document.createElement("span");
  span.className = `chip ${cls}`;
  const sr = document.createElement("span");
  sr.className = "visually-hidden";
  sr.textContent = srLabel + " ";
  const v = show(value);
  const txt = document.createElement("span");
  txt.textContent = v.text;
  if (v.blank) txt.className = "blank";
  span.append(sr, txt);
  return span;
}

function decisionButton(label, id, action, pressed, extraClass = "") {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `choice ${extraClass}`.trim();
  b.dataset.id = id;
  b.dataset.action = action;
  b.setAttribute("aria-pressed", String(pressed));
  b.textContent = label;
  return b;
}

function itemElement(f) {
  const decision = state.decisions.get(f.id);
  const li = document.createElement("li");
  li.className = "item" + (decision ? ` is-${decision}` : "");
  const info = document.createElement("div");
  info.className = "item-info";
  const where = document.createElement("p");
  where.className = "where";
  where.textContent = f.rows ? `Rows ${f.rows.join(" and ")}` : `Row ${f.row}`;
  if (f.column && KINDS[f.kind].level !== "row") where.textContent += ` \u00b7 ${f.column}`;
  info.append(where);

  if (KINDS[f.kind].level !== "row") {
    const change = document.createElement("p");
    change.className = "change";
    change.append(valueChip(f.before, "before", f.fixable ? "Now:" : "Value:"));
    if (f.fixable) {
      const arrow = document.createElement("span");
      arrow.className = "arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "\u2192";
      const after = f.kind === "whitespace" ? f.before.trim() : f.after;
      change.append(arrow, valueChip(after, "after", "Becomes:"));
    }
    info.append(change);
  } else {
    const rowText = document.createElement("p");
    rowText.className = "row-text";
    rowText.textContent = f.before;
    info.append(rowText);
  }
  const reason = document.createElement("p");
  reason.className = "reason";
  reason.textContent = f.reason + (f.fixable && KINDS[f.kind].level === "row" ? " The fix removes this row." : "");
  info.append(reason);

  const actions = document.createElement("div");
  actions.className = "item-actions";
  actions.setAttribute("role", "group");
  actions.setAttribute("aria-label", `Decision for ${where.textContent}`);
  if (f.fixable) {
    actions.append(
      decisionButton(decision === "accepted" ? "Accepted" : "Accept", f.id, "accepted", decision === "accepted", "accept"),
      decisionButton(decision === "rejected" ? "Rejected" : "Reject", f.id, "rejected", decision === "rejected", "reject"));
  } else {
    actions.append(decisionButton(decision === "checked" ? "Checked" : "Mark as checked", f.id, "checked", decision === "checked", "check"));
  }
  li.append(info, actions);
  return li;
}

function renderReview() {
  const { findings } = state.analysis;
  const groups = groupFindings(findings);
  const container = $("groups");
  container.replaceChildren();
  const fixes = findings.filter((f) => f.fixable).length;
  const reviews = findings.length - fixes;

  if (findings.length === 0) {
    $("review-summary").textContent = "Scribe found nothing to fix with the current settings. You can still download a copy and the empty change log.";
    $("review-progress").textContent = "";
    return;
  }
  $("review-summary").textContent =
    `Scribe found ${findings.length} things to look at: ${fixes} with a proposed fix and ${reviews} to check by hand. Nothing has changed yet. Accept the fixes you agree with.`;

  for (const g of groups) {
    const section = document.createElement("section");
    section.className = "group";
    section.setAttribute("aria-labelledby", `g-${g.kind}`);
    const head = document.createElement("div");
    head.className = "group-head";
    const h3 = document.createElement("h3");
    h3.id = `g-${g.kind}`;
    h3.textContent = g.title;
    const count = document.createElement("span");
    count.className = "count";
    count.textContent = String(g.items.length);
    const tag = document.createElement("span");
    tag.className = `tag ${g.mode}`;
    tag.textContent = g.mode === "fix" ? "Fix proposed" : "Review only";
    h3.append(" ", count);
    head.append(h3, tag);
    const about = document.createElement("p");
    about.className = "about-kind";
    about.textContent = g.about;
    section.append(head, about);

    const decided = g.items.filter((f) => state.decisions.has(f.id)).length;
    if (g.mode === "fix" && g.items.length > 1) {
      const bulk = document.createElement("div");
      bulk.className = "bulk";
      const all = document.createElement("button");
      all.type = "button";
      all.className = "btn small";
      all.dataset.bulk = g.kind;
      all.dataset.action = "accepted";
      all.textContent = `Accept all ${g.items.length}`;
      bulk.append(all);
      if (decided) {
        const clear = document.createElement("button");
        clear.type = "button";
        clear.className = "btn small link";
        clear.dataset.bulk = g.kind;
        clear.dataset.action = "clear";
        clear.textContent = "Undo all in this group";
        bulk.append(clear);
      }
      section.append(bulk);
    }

    const ul = document.createElement("ul");
    ul.className = "items";
    const limit = state.expanded.has(g.kind) ? g.items.length : ITEMS_SHOWN;
    for (const f of g.items.slice(0, limit)) ul.append(itemElement(f));
    section.append(ul);
    if (g.items.length > limit) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "btn small link";
      more.dataset.more = g.kind;
      more.textContent = `Show all ${g.items.length}`;
      section.append(more);
    }
    container.append(section);
  }
  updateProgress();
}

function updateProgress() {
  const { findings } = state.analysis;
  const fixes = findings.filter((f) => f.fixable);
  const decided = fixes.filter((f) => ["accepted", "rejected"].includes(state.decisions.get(f.id))).length;
  $("review-progress").textContent = fixes.length ? `${decided} of ${fixes.length} proposed fixes decided.` : "";
}

function decide(id, action) {
  const current = state.decisions.get(id);
  if (current === action) state.decisions.delete(id); // pressing again undoes it
  else state.decisions.set(id, action);
}

function refocus(selector) {
  const el = document.querySelector(selector);
  if (el) el.focus();
}

$("groups").addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  if (btn.dataset.more) {
    state.expanded.add(btn.dataset.more);
    renderReview();
    return;
  }
  if (btn.dataset.bulk) {
    const items = state.analysis.findings.filter((f) => f.kind === btn.dataset.bulk);
    for (const f of items) {
      if (btn.dataset.action === "clear") state.decisions.delete(f.id);
      else state.decisions.set(f.id, "accepted");
    }
    renderReview();
    renderDownload();
    refocus(`button[data-bulk="${btn.dataset.bulk}"][data-action="accepted"]`);
    return;
  }
  if (btn.dataset.id) {
    decide(btn.dataset.id, btn.dataset.action);
    renderReview();
    renderDownload();
    refocus(`button[data-id="${CSS.escape(btn.dataset.id)}"][data-action="${btn.dataset.action}"]`);
  }
});

// ---------- Download ----------

function currentOutput() {
  return buildOutput(state.dataset, state.analysis.findings, state.decisions);
}

function renderDownload() {
  const { findings } = state.analysis;
  const out = currentOutput();
  const accepted = findings.filter((f) => state.decisions.get(f.id) === "accepted").length;
  const rejected = findings.filter((f) => state.decisions.get(f.id) === "rejected").length;
  const fixes = findings.filter((f) => f.fixable).length;
  const waiting = fixes - accepted - rejected;
  const reviewOnly = findings.length - fixes;
  const parts = [`${accepted} ${accepted === 1 ? "fix" : "fixes"} accepted`, `${rejected} rejected`];
  if (waiting) parts.push(`${waiting} not decided`);
  if (reviewOnly) parts.push(`${reviewOnly} to check by hand`);
  $("download-summary").textContent =
    `${parts.join(", ")}. The cleaned file will have ${out.rows.length} rows. Anything you haven't accepted stays as it was in your original.`;
  if (accepted > 0) setStep("download");
  else setStep("review");
  renderPreview(out);
}

function renderPreview(out) {
  const table = $("preview");
  table.replaceChildren();
  const changed = new Map(); // "originalIndex:col" -> value in the original file
  for (const e of out.log) {
    if (e.decision === "accepted" && e.colIndex >= 0) {
      const i = e.row - 2;
      changed.set(`${i}:${e.colIndex}`, state.dataset.records[i][e.colIndex] ?? "");
    }
  }
  const kept = state.dataset.records.map((_, i) => i).filter((i) => !out.removedRows.includes(i));
  // Show rows with changes first so the preview proves something happened.
  const withChanges = kept.filter((i) => out.header.some((_, c) => changed.has(`${i}:${c}`)));
  const shown = (withChanges.length ? withChanges : kept).slice(0, 12);

  const thead = document.createElement("thead");
  const hr = document.createElement("tr");
  const corner = document.createElement("th");
  corner.scope = "col";
  corner.textContent = "Row";
  hr.append(corner);
  for (const h of out.header) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = h;
    hr.append(th);
  }
  thead.append(hr);
  const tbody = document.createElement("tbody");
  const outIndex = new Map(kept.map((orig, k) => [orig, k]));
  for (const i of shown) {
    const tr = document.createElement("tr");
    const rh = document.createElement("th");
    rh.scope = "row";
    rh.textContent = String(rowNumber(i));
    tr.append(rh);
    const row = out.rows[outIndex.get(i)];
    out.header.forEach((_, c) => {
      const td = document.createElement("td");
      const key = `${i}:${c}`;
      const v = row[c] ?? "";
      td.textContent = v === "" ? "" : v;
      if (changed.has(key)) {
        td.className = "changed";
        td.title = `Was: ${changed.get(key) === "" ? "blank" : changed.get(key)}`;
        const sr = document.createElement("span");
        sr.className = "visually-hidden";
        sr.textContent = ` (changed, was ${changed.get(key) || "blank"})`;
        td.append(sr);
      }
      tr.append(td);
    });
    tbody.append(tr);
  }
  table.append(thead, tbody);
  $("preview-note").textContent = withChanges.length
    ? `Showing ${shown.length} of the ${withChanges.length} rows you changed. Changed cells are highlighted. Row numbers match your original file.`
    : "No changes accepted yet, so this is the same as your original. Accept a fix above to see it here.";
}

function download(text, name, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const baseName = () => state.dataset.fileName.replace(/\.[^.]+$/, "");
const extension = () => (state.dataset.delimiter === "\t" ? "tsv" : "csv");

$("dl-clean").addEventListener("click", () => {
  download(cleanedText(state.dataset, currentOutput()), `${baseName()}-cleaned.${extension()}`,
    extension() === "tsv" ? "text/tab-separated-values" : "text/csv");
});
$("dl-log").addEventListener("click", () => {
  download(changeLogCsv(currentOutput()), `${baseName()}-change-log.csv`, "text/csv");
});
$("dl-r").addEventListener("click", () => {
  download(rScript(state.dataset, currentOutput(), { fingerprint: state.fingerprint }), `${baseName()}-cleaning.R`, "text/plain");
});

// ---------- Settings events ----------

$("id-column").addEventListener("change", (e) => {
  state.settings.idColumn = e.target.value === "" ? null : Number(e.target.value);
  runChecks();
});
$("codes").addEventListener("change", (e) => {
  state.settings.missingCodes = e.target.value.split(",").map((s) => s.trim()).filter((s) => s !== "" && !Number.isNaN(Number(s))).map(Number);
  e.target.value = state.settings.missingCodes.join(", ");
  runChecks();
  updateMissingCounts();
});
$("profile-body").addEventListener("change", (e) => {
  const input = e.target.closest("input[data-column]");
  if (!input) return;
  const name = input.dataset.column;
  const r = state.settings.ranges[name] || { min: null, max: null };
  r[input.dataset.which] = input.value === "" ? null : Number(input.value);
  state.settings.ranges[name] = r;
  runChecks();
  updateMissingCounts();
});

function updateMissingCounts() {
  const rows = $("profile-body").querySelectorAll("tr");
  state.analysis.profile.columns.forEach((col, i) => {
    if (rows[i]) rows[i].children[2].textContent = String(col.missing);
  });
}

// ---------- Loading events ----------

$("choose").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", (e) => loadFile(e.target.files[0]));
$("sample").addEventListener("click", loadSample);
$("reset").addEventListener("click", resetAll);

const dz = $("dropzone");
["dragenter", "dragover"].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.add("over"); }));
["dragleave", "drop"].forEach((t) => dz.addEventListener(t, () => dz.classList.remove("over")));
dz.addEventListener("drop", (e) => {
  e.preventDefault();
  loadFile(e.dataTransfer.files[0]);
});
// Stop the browser opening a file dropped just outside the box.
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());
