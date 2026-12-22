# OpenSpot Atlas

An open-source map of places in Istanbul where you can work on a laptop. Visitors will measure the internet speed, and the map will show what they measured.

**Now:** the map shows about 20,000 cafés, libraries, coworking spaces, universities and other places, in Turkish and English. Speed tests are the next stage. The server behind them is written but not online yet.

- No account, ads, cookies or analytics
- No Wi-Fi passwords, ever
- No stored IP addresses, router identifiers or location history
- Runs entirely on free services

`SPEC.md` describes how it works and `PLAN.md` what comes next.

## Run it

You need Python 3.11 or newer and Node 22 or newer.

```bash
cd pipeline && python3 -m venv .venv && . .venv/bin/activate && pip install -e '.[dev]'
```

```bash
python -m src.export --region istanbul --out dist
```

This reads the newest Overture Maps release, takes about half a minute and needs no key. Add `--offline` to use a small built-in sample instead.

```bash
cd ../web-app && npm ci && npm run dev
```

## Check it

```bash
(cd pipeline && ruff check . && pytest && python -m src.export --region istanbul --offline --out dist)
```

```bash
(cd web-app && npm run typecheck && npm run lint && npm test && npm run build && npx playwright test)
```

```bash
(cd worker-api && npm ci && npm run typecheck && npm run lint && npm test)
```

```bash
(cd snapshot && npm ci && npm run typecheck && npm run lint && npm test)
```

```bash
./scripts/audit_invariants.sh
```

The last script checks the rules that must never be broken, such as no password fields and no stored IP addresses.

## What the results will and will not prove

There are no accounts, so a determined person could send false results. Limits per place and per day, medians, and showing how many people tested make that harder, and the maintainer can reject false tests. Results are what visitors reported, not verified measurements.

## Publish it

1. In the repository settings, open **Pages** and set the source to **GitHub Actions**.
2. Run the **Publish** workflow from the Actions tab. After that it runs every 6 hours and on every push to `main`.

If a run fails, the site that is already live stays up.

## Licences

Code: AGPL-3.0-or-later. Data: see `DATA_LICENSES.md`.
