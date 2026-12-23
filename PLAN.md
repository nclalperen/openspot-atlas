# PLAN.md: build order

Each stage ends with something usable. A stage is done when every command in its gate exits 0 **and** its human steps are complete. Do not start a stage early, except that Stages 0 and 1 can run together, and so can the parts of Stage 2 that do not depend on the speed test.

| Stage | Result | Needs |
|---|---|---|
| 0. Choose the speed test | A measurement method we trust | 3-5 people in Istanbul |
| 1. Map | A public map of Istanbul venues, no speeds yet | Nothing |
| 2. Manual tests (v0.1) | Anyone can test a venue and see it on the map | Stage 0, a Cloudflare account, local testers |
| 3. Android app | Same UI with native manual tests | Stage 2, 2 Android phones |
| 4. Collector | Linked places re-test themselves | Stage 3, 2 phones for a week |
| 5. F-Droid | Listed in F-Droid | Stage 4 |

## Stage 0: Choose the speed test (Human)

1. Send the message in `SPEED_TEST_KIT.md` to 3-5 people in Istanbul on different providers.
2. Fill in the results table and apply its decision rule.
3. Ask Cloudflare whether a small speed test on the free Workers plan is acceptable.
4. If M-Lab wins, write to them, then update `SPEC.md` §1.3 and §7.

**Done when:** `SPEC.md` §1.3 names one method and the results table supports it.

## Stage 1: Map

1. Create the layout in `SPEC.md` §2 with licences, `.editorconfig`, CI and `shared/` files. Copy every test vector from the spec into `shared/contracts/test_vectors.json`.
2. Write `scripts/audit_invariants.sh` (see the end of this file). Add it to CI now, so the rules are enforced from the first commit.
3. Build the pipeline (`SPEC.md` §4): newest-release lookup, Overture import, merging, IDs, carry forward and export. Add an `--offline` mode that uses small fixtures.
4. Add the OSM and İBB layers as separate optional steps. A source that cannot be reached must not fail the build.
5. Build the web app: map, pins, filters, search, venue panel, Turkish and English. Leave out all testing buttons.
6. Add `publish.yml` to deploy to GitHub Pages.

**Tests that must exist**
- Turkish names: `IŞIK Kütüphanesi` normalises to `isik`, and `kadikoy` finds `Kadıköy`.
- Two branches of one chain 100 m apart stay separate.
- A venue with tests that disappears from the source is kept. One without tests is dropped after 3 releases.
- The build fails if an ODbL field reaches the catalogue.
- The same input always gives the same IDs.
- The pipeline works when invalid AWS credentials are set in the environment.
- Browser: map loads, filters change the count, the list works by keyboard, no console errors.

**Gate**

```bash
(cd pipeline && ruff check . && pytest)
```

```bash
(cd pipeline && python -m src.export --region istanbul --offline --out dist)
```

```bash
(cd web-app && npm ci && npm run typecheck && npm test && npm run build && npx playwright test)
```

```bash
./scripts/audit_invariants.sh
```

**Human**
- Create the GitHub repository and turn on Pages.
- Run the pipeline once without `--offline`. Expect about 17,400 venues and a catalogue under 600 KB gzipped.
- Check 30 random Kadıköy venues against what you or a local knows. If more than 6 are closed or wrong, raise the confidence cutoff before continuing. Also check a few coworking spaces and universities, because their rules depend on names.

## Stage 2: Manual tests, public v0.1

**Built before Stage 0 is finished:** step 1, step 3, the owner request form from step 4, and step 5. They stay switched off: `apiBase` is null and `SPEED_TEST_ENABLED` is `false`. Do not set `apiBase` before the privacy policy is public, because the owner form collects contact details.

1. Build the database, checks and endpoints (`SPEC.md` §5).
2. Build the speed endpoints and web client (`SPEC.md` §7.1-7.4).
3. Build scoring and the snapshot job (`SPEC.md` §6.1-6.2).
4. Add the test flow, consent, tags and owner request form to the web app.
5. Write `scripts/owner_requests.ts` and `scripts/reject_tests.ts`, the command that rejects bad tests.
6. Write `PRIVACY_POLICY.md` in both languages, and `DEPLOY.md`. Add steps to `publish.yml` that send the seed files to the database.
7. Add the access, quota and tag filters and panel sections, and the offline service worker. Stage 1 left them out because there was no data for them.

**Tests that must exist**
- Every row of the check table in `SPEC.md` §5.4, including the exact error code.
- A mobile network is refused for `web` and accepted for `android_manual`.
- `android_bg` with a location is refused.
- The same reporter, venue and day replaces the earlier test; it does not add one.
- One person testing in two different months counts as 1 person.
- An accepted test writes 2 rows. An unchanged venue writes 0.
- After a submission, no table contains the IP address or coordinates used in it.
- All scoring vectors, tier edges at 90, 91, 180 and 181 days, and an empty input.
- The speed test sends nothing to hosts outside `endpoints.json`.
- Cancelling a test submits nothing.
- With the API down, the map still loads.

**Gate**

```bash
(cd worker-api && npm ci && npm run typecheck && npm test)
```

```bash
(cd snapshot && npm ci && npm run typecheck && npm test)
```

```bash
(cd web-app && npm ci && npm run typecheck && npm test && npm run build && npx playwright test)
```

```bash
./scripts/audit_invariants.sh
```

**Human**
- Create the Cloudflare account, database and secrets by following `DEPLOY.md`.
- On the deployed Worker, confirm the speed endpoints stay under 10 ms CPU at the 99th percentile. If not, stop: the design needs to change.
- Repeat the Stage 0 test against our own endpoint. Record which server city each provider reaches.
- Have the privacy policy reviewed.
- Test 30-50 venues in the launch district, by you or local testers. This is what makes the launch worthwhile.
- Decide on a domain before announcing the site publicly.

## Stage 3: Android app

1. Create the project, the no-Google-services check and the task that builds and bundles the web app.
2. Build the web shell and message bridge (`SPEC.md` §8.2).
3. Build Wi-Fi reading (`SPEC.md` §8.3) and the native speed client (`SPEC.md` §7.5).
4. Add local storage and "Delete all my data".

**Tests that must exist**
- A placeholder BSSID or unknown name gives `NO_WIFI_ID`.
- Mobile data, VPN, metered and unvalidated networks are each refused.
- The bridge ignores messages from any other origin, and navigation elsewhere is blocked.
- The service worker does not register inside the app.
- Web and Android speeds agree within 10% at 10, 50 and 150 Mbps on a throttled local server.
- Deleting data removes the device secret too.

**Gate**

```bash
(cd android-app && ./gradlew checkNoGoogleServices testDebugUnitTest assembleDebug)
```

```bash
./scripts/audit_invariants.sh
```

**Human**
- Choose the final app name and permanent app ID before any public build.
- On 2 phones from different makers, one on Android 12 or later, confirm the app reads the real BSSID with the screen off. Stage 4 depends on this.

## Stage 4: Collector

1. Write the decision logic as one pure function covering every row in `SPEC.md` §8.5.
2. Add linking, the permission explanation, the background job and the night check.
3. Add the "My places" screen: pause, resume, remove, and the time of the last test.

**Tests that must exist**
- Every row of the decision table, passing and failing.
- An unlinked network causes no test **and leaves no record**.
- The same Wi-Fi name at another branch does not test without a location match.
- A new router at the same venue is learned only with a location match.
- Leaving before the second check cancels the test.
- Both night rules pause the place. A resumed place is not paused again.
- A second test within 7 days, or a third in one day, does not run.
- Withdrawing consent cancels scheduled jobs.

**Gate**

```bash
(cd android-app && ./gradlew checkNoGoogleServices testDebugUnitTest assembleDebug lintDebug)
```

```bash
./scripts/audit_invariants.sh
```

**Human**
- Run it for 7 days on 2 phones. Expect 0 tests on unlinked networks, 0 at home, and under 1% battery a day.
- If any test runs on an unlinked network, stop and fix it before anyone else installs the app.

## Stage 5: F-Droid

1. Write the build recipe, including the web app build from source.
2. Build twice on clean machines and compare the APKs.
3. Add store text and screenshots in both languages.
4. Add `android-release.yml` for GitHub releases.

**Gate**

```bash
(cd android-app && ./gradlew clean checkNoGoogleServices testReleaseUnitTest assembleRelease)
```

**Human**
- Point the app at a domain you own before this release. Installed apps keep the address they shipped with.
- Create the signing key, back it up in two places, and submit to F-Droid.

## What `audit_invariants.sh` checks

Check structure, not words. The interface may legitimately say "no password needed".

| Check | How |
|---|---|
| No password fields | Column names in migrations and field names in `api_types.ts` contain none of `password`, `passphrase`, `psk`, `wpa` |
| No router or phone identifiers sent | The same lists contain none of `bssid`, `ssid`, `mac`, `imei`, `android_id` |
| No stored IP or position | `measurements` and `tag_votes` have no `ip`, `lat` or `lng` column |
| No IP logging | No log call in `worker-api/src` references `CF-Connecting-IP`, `request.cf` or the request body |
| Privacy policy finished before the API is online | With `apiBase` set, `PRIVACY_POLICY.md` exists, is not marked as a draft and has no unfilled brackets |
| Cloudflare request logs off | `observability` is `{ "enabled": false }` in `wrangler.jsonc` |
| No Google services | `com.google.android.gms` and `com.google.firebase` are absent from the resolved Gradle dependencies |
| No hard-coded addresses | No `https://` address in source outside `endpoints.json`, tests and licence text |
| Library reporting off | `logAimApiUrl: null` is present wherever `SpeedTest` is created |
| Licence separation | The catalogue contains only its allowed fields |

Each check needs a test proving it fails on a bad example. Skip a check only when its module does not exist yet, and print that it was skipped.
