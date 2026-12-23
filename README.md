# Scribe

Scribe checks a research dataset for data-quality problems before analysis. It shows the evidence for every problem, lets you accept, edit or reject each proposed fix, and writes a cleaned copy. **Your original file is never changed.**

**Demo (sample data, runs in your browser): <https://soksan0.github.io/scribe-client-test/>**

![Scribe's review screen listing seeded problems with Accept and Reject buttons](docs/demo.png)

## Why it exists

I built it for a doctoral researcher whose Qualtrics survey exports had missing-value codes, duplicate participant IDs and invalid responses. They needed to fix them without silently altering the data, and to be able to show what changed.

## What it does

- Reads CSV, TSV, Excel, SPSS, Stata and R data files and profiles every column.
- Finds duplicate IDs and rows, missing-value tokens (`-1`, `nan`), odd categories, wrong types and dates, impossible values, outliers and cross-file mismatches.
- Gives each finding its file, column, row and reason. Only exact, reproducible fixes are proposed. Unclear cases stay review-only.
- Rebuilds a reviewed copy from the untouched original plus the fixes you accepted, so every decision can be undone.
- Exports the cleaned file, a decision log, a hash manifest, and an R script of the accepted changes.

## Decisions I made

- No hidden or automatic changes to research data.
- Everything runs locally. No accounts, no cloud storage.
- Gemini is optional and off by default. It can only propose fixes, never apply them, and each request needs in-app consent before sample rows are sent.
- Deliberately not included: statistics, manuscript review, OCR.

## How I used AI agents

Built with AI coding agents (Claude and Codex) under my direction. The review-first rules above are product decisions I set. The backend has automated tests and the browser flow has scripted journeys.

## Run it

Needs Python 3.11+ and Node.js 22+.

```bash
python3 -m venv .venv
.venv/bin/pip install -e '.[dev]'
npm ci
python3 scripts/start_scribe.py
```

On Windows, double-click `Start-Scribe-Windows.bat`. Full steps: [`docs/TESTING.md`](docs/TESTING.md). Optional Gemini: put `GEMINI_API_KEY=...` in a `.env` file in the project folder.

## Known limits

- Testing build, not a finished product. There is no login and no hosted version.
- The R script and the "verified" export (which reruns the script in R and compares the result) need R installed and have had less testing than the rest.
- Range, scale and missing-code rules need your confirmation before they change anything.
