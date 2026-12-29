# Scribe

Scribe helps you clean a survey export before you analyse it, and keeps a record of every change you make.

## The problem

Survey exports are rarely ready to analyse. A Qualtrics file often has:

- `-1` or `99` where someone skipped a question. Statistics software reads these as real numbers, so averages come out wrong.
- The same participant entered twice, or the same row exported twice.
- Answers outside the scale, like a 6 on a 1 to 5 question, or an age of 212.
- One answer written several ways: `Female`, `female`, `F`, `Female `.
- Dates in mixed formats, and two extra header rows that Qualtrics adds under the column names.

Fixing this by hand in a spreadsheet is slow. It's also easy to change something by accident, and hard to show a supervisor or reviewer exactly what you changed and why.

I built Scribe for a doctoral researcher in psychology who had this problem with their Qualtrics data.

## What Scribe does about it

1. **Load** a CSV or TSV file.
2. **Review** what Scribe found. Each finding gives the row, the column and the reason in plain words. Where there's a safe fix, you see the value before and after and choose Accept or Reject. Where there isn't, Scribe flags the cell and leaves it alone.
3. **Download** a cleaned copy, a change log of every finding and decision, and an R script that rebuilds the same cleaned file from your original.

## Try it

**<https://soksan0.github.io/scribe-client-test/>**

Click "Try with sample data" to see it work on a made-up Qualtrics export, or load your own file. The page runs entirely in your browser. Your file is not uploaded anywhere.

> This browser version goes live on that link once the `scribe-browser-mvp` branch is merged into `main`.

## What it checks

- Extra Qualtrics header rows (question wording and import codes)
- Rows that appear twice
- The same participant ID used more than once
- Codes that mean "no answer": `-1`, `99`, `-99`, `N/A`, `nan` and similar
- Extra spaces before or after a value
- One answer written with different capitals, or as a one-letter short form
- Numbers written as words (`forty` becomes `40`) and other text in number columns
- Values outside the allowed range for a column (Scribe guesses 1 to 5 for Likert items and 0 to 120 for age; you can change any range)
- Dates that are impossible, unclear (`03/04/2025`), or written in a different format

## What it never does

- It never changes anything you haven't accepted.
- It never touches your original file. The cleaned copy is rebuilt from the original plus the fixes you accepted, so you can change your mind and download again.
- It never guesses when the answer is unclear. Duplicate IDs with different answers, out-of-range values and ambiguous dates are flagged for you to check, not fixed.
- The browser version never sends your data anywhere.

## Browser version and full app

| | Browser version | Full app |
|---|---|---|
| Where it runs | This web page | Your own computer |
| File types | CSV, TSV | CSV, TSV, Excel, SPSS, Stata, R |
| Checks | The ones listed above | The same, plus outliers, near-duplicates and cross-file checks |
| Output | Cleaned file, change log, R script | Also a hash manifest, and an optional check that reruns the R script and compares the result |
| Setup | None | Python and Node.js (see below) |

The full app also has an optional Gemini assistant. It is off by default, can only propose fixes, and asks for your consent before any sample rows are sent.

## Known limits

- This is a testing build, not a finished product.
- The browser version reads CSV and TSV only. Save Excel files as "CSV UTF-8" first.
- Very large files (over 50 MB) are better handled by the full app.
- The R script has been checked by reading it, not yet by running it in R against every kind of file.
- Scribe cleans data. It doesn't run statistics or review your analysis.

## How it was built

I built Scribe with AI coding agents (Claude and Codex) working under my direction. The review-first rules above are my product decisions.

---

## For developers

**Browser version.** Plain HTML, CSS and JavaScript in `site/`, with no build step. The checks live in `site/scribe-core.js`, which works in the browser and in Node. `site/sample-survey.csv` is synthetic.

```bash
python3 -m http.server --directory site 8000     # then open http://localhost:8000
node --test tests/browser-mvp.test.mjs           # tests for the checks and the cleaned output
```

Pushing to `main` runs those tests and publishes `site/` to GitHub Pages.

**Full app.** Needs Python 3.11+ and Node.js 22+.

```bash
python3 -m venv .venv
.venv/bin/pip install -e '.[dev]'
npm ci
python3 scripts/start_scribe.py
```

On Windows, double-click `Start-Scribe-Windows.bat`. Full steps are in [`docs/TESTING.md`](docs/TESTING.md). For the optional Gemini assistant, put `GEMINI_API_KEY=...` in a `.env` file in the project folder.
