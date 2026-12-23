# Testing Scribe

Scribe runs on your own computer, so uploaded datasets stay there. GitHub is only used to download the code.

## What you need

- Python 3.11 or newer: <https://www.python.org/downloads/> (on Windows, tick **Add python.exe to PATH**)
- Node.js 22.13 or newer: <https://nodejs.org/>
- Optional: R with `Rscript` on your PATH, needed only for the verified clean export. Without it Scribe still makes a review package.

On Windows, close and reopen PowerShell after installing.

## Get the code

Download the ZIP from the green **Code** button and unzip it, or clone it:

```bash
git clone https://github.com/Soksan0/scribe-client-test.git
cd scribe-client-test
```

## Start it

**Windows:** double-click `Start-Scribe-Windows.bat`. If Windows blocks it, right-click, choose Properties, tick **Unblock**, and retry. From PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\Start-Scribe-Windows.ps1
```

**macOS or Linux:**

```bash
python3 -m venv .venv
.venv/bin/pip install -e '.[dev]'
npm ci
python3 scripts/start_scribe.py
```

The first run can take a few minutes. Open the address printed in the terminal, usually <http://localhost:3000>, and keep that window open while you work. Press Ctrl+C in it to stop Scribe.

## What to try

1. Create a project and upload a CSV, TSV, XLSX, SAV, DTA or RDS file (up to 250 MB). Use a sample or copied dataset first.
2. Open Issues. Accept a safe correction, edit one before accepting, and reject or defer one that needs study context.
3. Generate a review package from Exports. If R is installed, try the verified clean export.
4. Try Settings, Trash, Restore and exact-name permanent delete on a test project only.

## Privacy

- Never put real research data in GitHub.
- Project data lives in `.scribe_data/`, and secrets in `.env`. Both are ignored by Git.
- Gemini is off unless you set a key, and each request still needs in-app consent before sample rows are sent.

## Feedback

Tell me about unclear explanations, suggestions that feel too aggressive or too cautious, missing cleaning strategies, and file types that fail. For a bug, send a screenshot of the page and the terminal, the file type, what you expected, and what happened.
