# SPEC.md: OpenSpot Atlas

Version 2, 2026-12-22.

**How to read the evidence labels:** *(tested)* means it was run on 2026-12-22. *(proposed)* means it is a starting value to adjust with real use.

## 1. Overview

### 1.1 What it does

A person opens the map, finds a cafe, library or coworking space in Istanbul, and sees how fast its internet was when other visitors tested it. Anyone can add a test in about 30 seconds without an account.

### 1.2 Fixed decisions

| Topic | Decision |
|---|---|
| City | Istanbul |
| Launch area | One district with 30-50 hand-tested venues. Default: Kadıköy *(proposed)* |
| Collector | "Confirm once": only re-tests places the user has tested by hand |
| Neighbourhood speed estimates | Not in v1 |
| Router identifiers | Never leave the phone, hashed or not |
| Hosting | GitHub Pages for the site and data, Cloudflare Workers for the API |

### 1.3 Open decision: the speed test

The default is our own test endpoint on Cloudflare (§7). The home tests in `SPEED_TEST_KIT.md` confirm or change this before Stage 2. All speed code sits behind one interface (§7.1), so switching to M-Lab (Appendix A) changes one module per platform.

### 1.4 Parts

| Part | Job | Runs on |
|---|---|---|
| Pipeline | Builds the venue catalogue from open data | A maintainer's computer or GitHub Actions |
| Worker API | Accepts tests, tags and owner requests; hosts the speed test | Cloudflare Workers + D1 |
| Snapshot job | Turns raw tests into public scores every 6 hours | GitHub Actions |
| Web app | Map, filters, details, manual tests | GitHub Pages |
| Android app | Same UI, native tests, collector | The user's phone |

Map reads use static files only. If the API is down or over its free limit, the map still works.

## 2. Repository layout

```text
openspot-atlas/
├── SPEC.md  PLAN.md  README.md  LICENSE          # AGPL-3.0-or-later
├── DATA_LICENSES.md  PRIVACY_POLICY.md  DEPLOY.md
├── .github/workflows/
│   ├── ci.yml                    # lint and tests for every module
│   ├── publish.yml               # every 6 h: export, score, deploy site
│   └── android-release.yml
├── shared/
│   ├── config/endpoints.json     # every URL used by any module
│   ├── config/speed_profiles.json
│   ├── config/limits.json        # daily limits, keeping times, consent version
│   └── contracts/                # enums.json, asn_rules.json, api_types.ts, test_vectors.json
├── pipeline/
│   ├── config/regions.yaml
│   ├── input/                    # manual downloads, e.g. İBB Wi-Fi file
│   ├── src/                      # fetch_overture, fetch_osm, fetch_ibb, dedupe, carry_forward, export
│   └── tests/fixtures/
├── worker-api/
│   ├── wrangler.jsonc
│   ├── migrations/0001_init.sql
│   ├── speed-blobs/              # generated at build, not committed
│   ├── src/{routes,guards}/      # plus index, cron, time; speed/ comes with the test
│   └── tests/
├── snapshot/                     # scoring code and its tests
├── web-app/
│   ├── src/{map,components,services,speed,bridge,i18n}/
│   └── e2e/
├── android-app/app/src/main/java/<app id>/{bridge,data,collector,speed}/
└── scripts/                      # audit_invariants.sh, owner_requests.ts, reject_tests.ts, owner_issue.sh
```

`endpoints.json` holds `siteBase`, `dataBase`, `apiBase`, `speedOrigin`, `tileStyleLight`, `tileStyleMinimal` and `allowedOrigins`.

## 3. Shared vocabulary (`enums.json`)

**Categories:** `cafe`, `library`, `coworking`, `university`, `bookstore`, `mall`, `ikea`, `municipal_wifi`, `other_public`

**Access:**

| Value | Meaning |
|---|---|
| `open` | No login |
| `captive_portal_click` | Accept terms on a page |
| `captive_portal_sms` | Phone or ID check |
| `captive_portal_email` | Email address required |
| `receipt_code` | Code on the receipt |
| `ask_staff` | Ask staff |
| `membership` | Library card, app or account |
| `day_pass` | Paid pass |
| `eduroam` | University login |
| `unknown` | Not reported |

**Quota:** `unlimited`, `data_capped`, `time_capped`, `throttled`, `unknown`. `data_capped` needs `quota_mb`; `time_capped` needs `quota_minutes`.

**Reported by visitors:**

| Field | Values |
|---|---|
| `power_outlets` | `none`, `few`, `some`, `many` |
| `noise_level` | `quiet`, `moderate`, `loud` |
| `seating_comfort` | `poor`, `ok`, `good` |
| `laptop_policy` | `welcome`, `some_tables`, `some_hours`, `discouraged` |
| `ethernet`, `ssh_blocked`, `vpn_blocked`, `git_blocked` | `yes`, `no` |

An unreported field is absent. Do not store `unknown` votes. Owners may report only `access`, `quota`, `power_outlets`, `laptop_policy` and `ethernet` (`owner_fields`): facts, not opinions or speeds.

**Speed bands** (download / upload in Mbps, both must be met):

| Band | Meets | Colour |
|---|---|---|
| `fast` | ≥ 50 and ≥ 15 | Emerald |
| `good` | ≥ 20 and ≥ 8 | Teal |
| `basic` | ≥ 8 and ≥ 3 | Amber |
| `slow` | Anything else | Coral |

## 4. Venue pipeline (`/pipeline`)

### 4.1 Region

```yaml
regions:
  istanbul:
    timezone: Europe/Istanbul
    bbox: {xmin: 28.50, ymin: 40.80, xmax: 29.45, ymax: 41.32}
    launch_area:
      name: Kadıköy
      bbox: {xmin: 29.0148, ymin: 40.9500, xmax: 29.1112, ymax: 41.0123}
    default_radius_m: 65
```

### 4.2 Overture places (main source)

- Path: `s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*`, region `us-west-2`, no credentials needed.
- **Find the newest release at run time** by listing the `release/` prefix. Only two releases are kept, so a fixed one expires *(tested)*.
- Ignore any AWS credentials in the environment. They make the public read fail.
- Keep `confidence >= 0.55` and drop `operating_status` values that mean closed.
- Drop names that contain a phone number. They are adverts, and the number is personal data.
- Use `taxonomy.primary`. The old `categories` field no longer exists *(tested)*.
- **Do not trust the type alone.** Of 624 `coworking_space` records, about 5 were shared workspaces; the rest were ordinary offices. About 100 real ones (Regus, eOfis, Workinton, Kolektif House) were filed as estate agents or advertising agencies. About half of `college_university` was driving schools, nurseries and publishers *(tested)*. So the name must support the category.

The rules are in `pipeline/config/regions.yaml`. The first match wins.

| Our category | Type must be | Name must | December 2026 count *(tested)* |
|---|---|---|---|
| `coworking` | Any type | Say coworking, shared or serviced office, or a known brand | 108 |
| `library` | `library`, `campus_building`, `college_university`, `government_office` | Say library or reading room | 228 |
| `university` | `college_university` | Say university, faculty, campus and so on. Never a private school, hospital or club. | about 650 |
| `ikea` | `furniture_store` | Be exactly `ikea` | 4 |
| `mall` | `shopping_mall` | Say AVM, mall, outlet, çarşı or pasaj | about 455 |
| `cafe` | `cafe`, `coffee_shop` | Any name | 14,887 |
| `bookstore` | `bookstore` | Any name | about 1,030 |

This gives 17,366 venues, about 1,800 of them in Kadıköy district.

Read `sources[].dataset` and `sources[].license` for every venue and carry them into the output.

### 4.3 OpenStreetMap (optional extra layer)

- Query Overpass inside the bounding box for `amenity` = `cafe`, `library` or `coworking_space`, and for anything with `internet_access` = `wlan`, `yes` or `wired`.
- **Accept only places open to visitors.** The list of tags is in `pipeline/config/regions.yaml`. A Wi-Fi tag alone is not enough: the first live import also brought in schools, offices, a bank and clinics *(tested)*. Never import a place tagged as a school.
- Apply the name rules of §4.2 too. Of 247 places tagged as a library, 104 were mostly stationers and publishers *(tested)*.
- Match against the catalogue more loosely than within one source: same normalised name within 75 m, or within 40 m when one name starts like the other and contains all its words ("Espressolab" and "Espressolab Bebek"). Ignore a leading "İBB".
- Read `internet_access:fee` as a price hint: `no` → `free`, `customers` → `customers`, `yes` → `paid`, anything else → `available`. It does not say how people log in, so never turn it into an `access` value.
- If the server cannot be reached, reuse the last saved answer.
- Send a descriptive `User-Agent` with the project URL and no personal details. Make one request per run and cache it.
- Also take district polygons from Overture `divisions` (`subtype = county`), which are ODbL *(tested)*. Use them to give every venue a district.
- Everything in this section goes only into the ODbL file (§4.6).

*Tested: the import runs in the publishing workflow. The Overpass server cannot be reached from every network.*

### 4.4 İBB municipal Wi-Fi (optional extra layer)

- Search `https://data.ibb.gov.tr/api/3/action/package_search?q=wifi` for a dataset with coordinates.
- If the portal cannot be reached, read a file placed in `pipeline/input/`. If neither exists, skip the layer and say so. Never fail the build.
- Set `category = municipal_wifi` and `access = membership`. Leave quota as `unknown`: press reports say the quota was removed in 2024.
- Confirm the portal's licence before publishing the layer.

*Tested: the portal does not answer from the planning machine or from GitHub (22 December 2026). Expect to need a manual download.*

### 4.5 Merging and stable IDs

**Name normalisation:** replace `İ I ı`→`i`, `Ş ş`→`s`, `Ğ ğ`→`g`, `Ü ü`→`u`, `Ö ö`→`o`, `Ç ç`→`c`, then lowercase, remove remaining accents and punctuation, and collapse spaces. Remove the words `cafe`, `kafe`, `kahve`, `coffee`, `subesi`, `kutuphanesi` unless nothing would remain.

**Merge two records when** they are within 20 m with token-sort similarity ≥ 0.82, or within 40 m with similarity ≥ 0.88 and compatible categories. At 0.78, 8 of 27 inexact merges joined different cafés that share a district name; at 0.82 none of 16 did *(tested)*. Never merge a library into its university.

**IDs:** `venue_id = "v_" + first 12 hex of SHA-256("overture:" + overture_id)`. For OSM-only venues use `"osm:node/123"`, and for İBB `"ibb:" + dataset id`.

**Carry forward.** Between two monthly releases, 1,029 of 17,665 Istanbul venues (5.8%) disappeared, and only 21 came back under a new ID *(tested)*. Without this step, their tests would be lost every month:

1. Load the previous published catalogue and the list of venue IDs that have tests or tags.
2. If a missing venue matches a new one (same normalised name within 40 m), write an alias from the old ID to the new one.
3. If it has community data, keep it and set `source_missing_since`.
4. If it has none, drop it after it has been missing from 3 releases in a row.
5. Drop a venue at once if the source marks it closed, or if it is still in the source but our category rules now refuse it and nobody has tested it.
6. Keep a venue that falls below the confidence cutoff until it falls below 0.45, so it does not flicker in and out.

### 4.6 Output files and licences

| File | Content | Licence |
|---|---|---|
| `istanbul.catalog.v1.json` | Overture venues: ID, name, position, category, radius | CDLA-Permissive-2.0, with some Apache-2.0 (Foursquare) and CC0 (AllThePlaces) records |
| `istanbul.osm.v1.json` | OSM fields and districts by venue ID, plus OSM-only venues | ODbL-1.0 |
| `istanbul.ibb.v1.json` | Municipal hotspots | To confirm |
| `istanbul.metrics.v1.json` | Our scores and tags | CC BY 4.0 *(proposed)* |
| `istanbul.manifest.v1.json` | Region, launch area, release, update time and the list of files | – |
| `istanbul.state.v1.json` | Replaced IDs and missing venues, read by the next run | Same as the catalogue |
| `unpublished/seed_01.sql` … | ID, position and radius only, for D1 | Not published |

- The browser joins the files by venue ID. The build must fail if an ODbL field appears in the catalogue.
- `DATA_LICENSES.md` lists every source with its notice. The map always shows OpenStreetMap and OpenFreeMap credit.
- Keeping files separate is a careful default, not legal advice.
- Never publish the `unpublished/` and `raw/` folders. `scripts/copy_data.mjs` copies only what the manifest lists.
- Districts are one character per venue in catalogue order. Both files carry a `catalog_id`; ignore the districts if the two differ.
- Stop the build if the catalogue shrinks below 80% of the last one, or if the last one cannot be downloaded for any reason other than "nothing published yet".
- Attach the raw extract of each Overture release to a GitHub release, because Overture deletes old releases.

**Size budget:** catalogue ≤ 600 KB gzipped. It measured 414 KB with 17,366 venues *(tested)*.

**Seeding:** the seed files also carry the replaced IDs, and move an owner's decision to the new ID. Without that, a removed venue would come back when the source replaces its ID. For venues, use the statement below. An unchanged venue then costs no write quota, and a new one costs 1 row *(tested)*. Split seeding over several days if it would exceed 80,000 rows.

```sql
INSERT INTO venues (id, lat, lng, radius_m, active) VALUES (?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  lat = excluded.lat, lng = excluded.lng, radius_m = excluded.radius_m, active = excluded.active
WHERE lat IS NOT excluded.lat OR lng IS NOT excluded.lng
   OR radius_m IS NOT excluded.radius_m OR active IS NOT excluded.active;
```

## 5. API (`/worker-api`)

### 5.1 Free-plan budget

| Limit | Free plan | Our use |
|---|---|---|
| Worker requests | 100,000/day | About 22 per manual test |
| CPU time | 10 ms/request | Stream; never build large responses in code |
| D1 rows written | 100,000/day | 2 per accepted test |
| D1 rows read | 5,000,000/day | Mostly the 4 daily exports |
| D1 queries | 50/request | 2: one lookup and one `batch()`, which counts as 1 |
| SQL statement | 100 KB | Seed 500 rows per statement |

Requests are the tightest limit: about 4,500 tests would use the whole day. Accept at most **3,000 measurements a day** *(proposed)*, then return `DAILY_LIMIT`.

**Known weakness:** someone could drain the request quota by calling the test endpoint repeatedly. The rate-limit binding slows this but still counts as requests. With our own domain, add Cloudflare's free firewall rate-limit rule in front. `SPEED_TEST_ENABLED=false` turns testing off without touching the map.

### 5.2 Database (`0001_init.sql`)

This schema was loaded and exercised in a local D1 emulator *(tested)*. `WITHOUT ROWID` and no secondary indexes keep each insert to 1 written row.

```sql
CREATE TABLE venues (
  id        TEXT PRIMARY KEY,
  lat       REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng       REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m  INTEGER NOT NULL DEFAULT 65 CHECK (radius_m BETWEEN 30 AND 120),
  active    INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
) WITHOUT ROWID;

CREATE TABLE venue_aliases (
  old_id TEXT PRIMARY KEY,
  new_id TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE measurements (
  venue_id    TEXT NOT NULL,
  day         TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  reporter    TEXT NOT NULL CHECK (length(reporter) = 16),
  source      TEXT NOT NULL CHECK (source IN ('web', 'android_manual', 'android_bg')),
  provider    TEXT NOT NULL CHECK (provider IN ('cf_worker', 'mlab_ndt7')),
  time_bucket TEXT NOT NULL CHECK (time_bucket IN ('weekday_am', 'weekday_pm', 'weekend')),
  down_mbps   REAL NOT NULL CHECK (down_mbps > 0 AND down_mbps <= 5000),
  up_mbps     REAL NOT NULL CHECK (up_mbps > 0 AND up_mbps <= 5000),
  latency_ms  REAL NOT NULL CHECK (latency_ms >= 0.5 AND latency_ms <= 10000),
  down_capped INTEGER NOT NULL DEFAULT 0 CHECK (down_capped IN (0, 1)),
  up_capped   INTEGER NOT NULL DEFAULT 0 CHECK (up_capped IN (0, 1)),
  server_code TEXT,
  asn         INTEGER,
  rejected    INTEGER NOT NULL DEFAULT 0 CHECK (rejected IN (0, 1)),
  PRIMARY KEY (venue_id, day, reporter)
) WITHOUT ROWID;

CREATE TABLE tag_votes (
  venue_id TEXT NOT NULL,
  field    TEXT NOT NULL,
  reporter TEXT NOT NULL CHECK (length(reporter) = 16),
  value    TEXT NOT NULL,
  day      TEXT NOT NULL,
  PRIMARY KEY (venue_id, field, reporter)
) WITHOUT ROWID;

CREATE TABLE owner_requests (
  id           TEXT PRIMARY KEY,
  venue_id     TEXT NOT NULL,
  request_type TEXT NOT NULL CHECK (request_type IN ('update_specs', 'delist_venue', 'report_closed')),
  contact      TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_day  TEXT NOT NULL,
  delete_after TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE venue_overrides (
  venue_id            TEXT PRIMARY KEY,
  status              TEXT NOT NULL CHECK (status IN ('active', 'delisted', 'closed')),
  owner_reported_json TEXT,
  updated_day         TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE daily_counters (
  day  TEXT NOT NULL,
  kind TEXT NOT NULL,
  n    INTEGER NOT NULL,
  PRIMARY KEY (day, kind)
) WITHOUT ROWID;
```

- `tag_votes.value` for `quota` includes the size, as in `data_capped:500`, so the kind and size always change together.
- `day` and `time_bucket` are set by the server in `Europe/Istanbul`. No finer time is stored.
- A second test by the same reporter at the same venue on the same day replaces the first. If the maintainer rejected the first, the replacement stays rejected.

### 5.3 Reporter ID

The device creates a random 32-byte secret once and keeps it. For each submission:

```text
reporter = first 16 hex of HMAC-SHA256(secret, venue_id + "|" + "YYYY-MM")
```

- The month is the current month in the region's timezone.
- One person has different IDs at different venues, so visits cannot be linked.
- It changes monthly, so distinct people may only be counted **within one calendar month**. Counting across months would count one person twice.
- Test vector *(tested)*: secret bytes `00 01 … 1f`, venue `v_9f3a1c2e8b40`, month `2026-12` → `6b3fdac627edd372`.

### 5.4 `POST /v1/measurements`

```json
{
  "venue_id": "v_9f3a1c2e8b40",
  "source": "web",
  "provider": "cf_worker",
  "reporter": "6b3fdac627edd372",
  "location": { "lat": 40.9903, "lng": 29.0275, "accuracy_m": 18.5 },
  "down_mbps": 42.6,
  "up_mbps": 14.8,
  "latency_ms": 9.4,
  "down_capped": false,
  "up_capped": false,
  "server_code": "IST",
  "consent_version": 1
}
```

While `SPEED_TEST_ENABLED` is not `true`, refuse everything with 503 `TESTING_OFF`. Otherwise check in this order and stop at the first failure:

| # | Check | Status and code |
|---|---|---|
| 1 | Body under 4 KB, known fields only, values within the database limits | 400 `INVALID_BODY` |
| 2 | Consent version is current | 400 `CONSENT_REQUIRED` |
| 3 | Rate limit binding: 10 submissions per 60 s per IP. The key exists only in the binding | 429 `SLOW_DOWN` |
| 4 | Network is not a VPN or data centre (§5.5) | 422 `VPN_OR_DATACENTER` |
| 5 | Network is not mobile. `source = web` only | 422 `MOBILE_NETWORK` |
| 6 | Venue exists after following one alias, is active, and is not delisted or closed | 404 `VENUE_NOT_FOUND` |
| 7 | Location (rules below) | 422 `LOW_ACCURACY` or `TOO_FAR` |
| 8 | Venue has under 30 tests today by other people, and the city is under its daily limit | 429 `VENUE_LIMIT` or `DAILY_LIMIT` |
| 9 | Save the test and add 1 to the counter in one `batch()` | 201 |

**Location rules**
- `web` and `android_manual` must send a location. Accuracy above 100 m is `LOW_ACCURACY`. Distance above `min(150, radius_m + accuracy_m)` is `TOO_FAR`.
- `android_bg` must **not** send a location. The phone has already checked it. Reject the field with `INVALID_BODY`.
- Distance uses the haversine formula with radius 6,371,008.8 m. Vector: (40.9903, 29.0275) to (40.9909, 29.0281) = 83.6 m *(tested)*.
- Discard the coordinates straight after the check.

**Success reply:** `{"status": "accepted", "visible_after": "<next snapshot time>"}`

**Every error reply:** `{"error": {"code": "...", "message": "..."}}`. The web app supplies the user-facing wording.

### 5.5 Network rules (`asn_rules.json`)

Read `request.cf.asn` in memory. All owners below were checked against RIPE data *(tested)*.

- **Mobile (Türkiye):** 16135 Turkcell, 20978 TT Mobil, 15897 Vodafone.
- **VPN and data centre:** 13335 Cloudflare WARP, 36183 Akamai, 54113 Fastly, 16509 and 14618 Amazon, 396982 Google Cloud, 8075 Microsoft, 24940 Hetzner, 14061 DigitalOcean, 16276 OVH, 20473 Vultr, 63949 Linode, 51167 Contabo, 12876 Scaleway, 9009 M247, 212238 and 60068 Datacamp, 207137 and 136787 PacketHub, 62371 and 209103 Proton.
- **Never block:** 9121 and 47331 Türk Telekom, 34984 Superonline, 12735 TurkNet, 47524 Türksat, 8386 and 15924 Vodafone Net.

The Android app may submit from a mobile network, because some cafes run on a 4G/5G router and the phone has already checked that it is on unmetered Wi-Fi. A website cannot check this.

Apple Private Relay and VPN users are refused. The message must say how to turn it off for the test.

### 5.6 Other endpoints

| Endpoint | Purpose | Notes |
|---|---|---|
| `GET /v1/health` | Version, whether testing is on | No database access |
| `POST /v1/venues/:id/tags` | One or more tag votes | Checks 1, 3, 6 and 8. One vote per reporter and field; a new vote replaces the old |
| `POST /v1/venues/:id/owner-request` | Update, delist or closed | 3 per 60 s per IP, 5 waiting per venue, 100 a day overall |
| `GET /v1/internal/export` | Paged rows for the snapshot job: `measurements`, `tag_votes`, `venue_overrides` | `Authorization: Bearer`, compared in constant time. Never owner contacts |
| `GET /v1/internal/waiting` | Number of owner requests waiting | Same token |
| `GET /speed/down`, `POST /speed/up` | Speed test (§7.2) | 120 requests per 60 s per IP |

- CORS allows only origins in `allowedOrigins`, including `https://appassets.androidplatform.net` for the Android app.
- Cloudflare's rate-limit binding only offers windows of 10 or 60 seconds. Limits are per Cloudflare location and approximate. Treat them as a speed bump, not a guarantee.
- Never log request bodies, IP headers or coordinates.
- Keep `observability` off in `wrangler.jsonc`. Cloudflare turns it on for new Workers, and its request logs keep headers, which can include the visitor's IP address.
- Accept JSON only by its content type, so another website cannot post without a CORS check.

**Owner requests**
1. The form asks for a contact address, says why and for how long it is kept, and links the privacy policy.
2. The snapshot job opens or updates a GitHub issue with only the *number* waiting. GitHub then emails the maintainer.
3. The maintainer runs `scripts/owner_requests.ts` to list, approve or reject. They check the person through the venue's own public website or social account.
4. Approval writes `venue_overrides`. The script copies the facts inside the database, so text from strangers never becomes part of a command. `restore` undoes a removal. Owner-supplied facts are always labelled "Reported by the owner".
5. Contact details are deleted 30 days after a decision, and after 90 days in any case.

**Daily cleanup (Cron Trigger):** delete tests and votes older than 180 days, expired owner requests, and counters older than 7 days.

### 5.7 What this does not stop

There are no accounts, so a determined person can send false data by inventing reporters and coordinates. The defences are limits per venue and city, medians, showing how many people tested, and `scripts/reject_tests.ts`, which marks tests as rejected by venue, day or network. Say this plainly in the README. Do not claim results are verified.

## 6. Scores and web app

### 6.1 Scoring (`/snapshot`)

Pure functions, run every 6 hours. Ignore rejected rows and rows older than 180 days.

- **Weight:** `w = 2^(−age_days / 35)`.
- **Weighted percentile *p*:** sort by value. Take the first value whose running weight reaches `p × total weight`.
- **Published values:** median download, upload and latency. Add the 25th percentile upload ("slower moments") when there are at least 4 tests.
- **"At least" flag:** if the chosen value came from a capped test (§7.4), show "at least X".
- **Time buckets:** `weekday_am` is Mon-Fri 06:00-12:59, `weekend` is Sat-Sun, `weekday_pm` is everything else. Publish a bucket only with 2 or more tests.
- **People:** the highest number of distinct reporters in any single calendar month. Reporter IDs also depend on the venue ID, so count tests sent to a replaced ID separately.
- **Server:** the one that belongs to the published latency.

**Test vector** *(tested)*: ages 1, 10, 35, 70, 120 days; downloads 42, 18, 55, 30, 8; uploads 12, 6, 20, 9, 2.
Total weight 2.643601. Median download 42, median upload 12, 25th percentile upload 6.

| Tier | Rule |
|---|---|
| `tested` | Newest test within 90 days |
| `stale` | Newest test 91-180 days ago |
| `untested` | No tests in 180 days |

| Confidence | Rule |
|---|---|
| `high` | Total weight ≥ 4, people ≥ 2, newest within 30 days |
| `medium` | Total weight ≥ 1.5, people ≥ 2, newest within 60 days |
| `low` | Any other tested venue. If people = 1, label it "Tested by one person" |

**Tags:** use votes from the last 180 days. Show the most common value with its vote count. On a tie, show nothing. One vote reads "1 person says". For a quota, count the kind first, then its size among those who chose that kind.

### 6.2 Snapshot file and publishing

```json
{
  "version": 1,
  "region": "istanbul",
  "generated_at": "2026-12-22T12:00:00Z",
  "venues": {
    "v_9f3a1c2e8b40": {
      "tier": "tested", "confidence": "medium", "tests": 6, "people": 3, "last_day": "2026-12-18",
      "down": 42.1, "up": 12.4, "up_p25": 6.2, "latency": 9.4, "server": "IST",
      "down_at_least": false, "up_at_least": false,
      "buckets": { "weekday_pm": { "down": 38.0, "up": 11.2, "tests": 4 } }
    }
  },
  "tags": { "v_9f3a1c2e8b40": { "power_outlets": ["many", 3] } },
  "owner_facts": { "v_9f3a1c2e8b40": { "access": "open" } },
  "hidden": ["v_1554d8cef943"]
}
```

- `tags`, `owner_facts` and `hidden` stand beside `venues`, because a place can have any of them without a test.
- `hidden` lists removed and closed places without saying which. Publish nothing else about them. The browser leaves them out.
- `publish.yml` exports from the API, scores, builds the site and deploys to GitHub Pages. Nothing is committed to the repository. Its API steps are skipped while `apiBase` is null.
- The export holds single tests. Never cache it or attach it to a workflow run.
- If the export fails, keep the previous snapshot and fail the job visibly.
- GitHub turns off scheduled jobs after 60 days without repository activity. Each run must re-enable its own workflow through the GitHub API. The site must also show "Data last updated …" and a warning after 24 hours.

### 6.3 Map

- MapLibre GL JS with OpenFreeMap. Start with the minimal style `https://tiles.openfreemap.org/styles/positron`, so the pins stand out, and offer the detailed style `https://tiles.openfreemap.org/styles/liberty`. Hide the detailed style's own shops and cafés, because they look like ours.
- Draw pins on demand with `map.setMissingStyleImageResolver()`. The older `styleimagemissing` event no longer accepts images *(tested)*.
- If the background cannot load, show the pins on a plain colour and say so. The list must keep working without the map.
- This worker setup was built with Vite and loaded in Chromium *(tested)*:

```ts
import { Map, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
setWorkerUrl(workerUrl);
```

- Set Vite `base: './'` so one build works on GitHub Pages and inside Android.
- Open on the launch area. Cluster pins.

| Pin | Look |
|---|---|
| Tested | Solid pill with the band colour **and** download / upload numbers |
| Stale | Same, desaturated with a dashed edge and "Needs a re-test" |
| Untested | Small hollow outline with a category icon |

Draw pins in code as SVG. Never rely on colour alone.

**Empty map problem:** once the launch area has 30 tested venues, show "Tested only" by default with a clear switch to show the rest. Before that, show everything with a short note inviting people to test.

### 6.4 Filters

All filtering happens in the browser on the loaded files.

- Minimum upload: any, 5, 10, 20, 50 Mbps. Put this first; it decides video call quality.
- Minimum download: any, 15, 50, 100 Mbps.
- Tested only / include untested.
- Hide the speed, access and tag filters until at least one venue has data for them.
- Category. On by default: cafe, library, coworking, university. Off: mall, bookstore, IKEA, municipal Wi-Fi.
- Access: no login, no time limit, unlimited.
- Outlets, quiet, laptops welcome, Ethernet.
- Search by venue or district, ignoring Turkish accents: `kadikoy` finds `Kadıköy`.

### 6.5 Venue panel

1. **Header:** name, category, district, distance if allowed, and for example "Tested 4 days ago · 6 tests · at least 3 people".
2. **Speed:** large download and upload, "slower moments" upload, and latency with the test server's city. Weekday and weekend table if available.
3. **Untested:** "No one has tested this place yet." Never show an estimate.
4. **Access and quota.** For open networks add: "Open network. Avoid sensitive work without extra protection."
5. **Workability tags** with vote counts, and owner-reported facts in a separate labelled box.
6. **Buttons:** Test this place, Update info, Do you run this place? Hide each one while the API behind it is off.

**Languages:** Turkish and English from the first release, chosen from the browser setting. No text may be hard-coded in components.

**Accessibility:** WCAG 2.1 AA. The venue list must be usable by keyboard and screen reader without the map.

### 6.6 Manual test flow on the web

1. Explain the test: about 30 seconds, up to about 75 MB. If the venue has a data limit, warn first.
2. Ask for consent (§9.2) the first time.
3. Get the location and check the distance locally before using any data.
4. Ask: "Are you connected to this venue's Wi-Fi?" with Yes and "No, I'm on mobile data". Stop on No.
5. Run the test with progress and a Cancel button. Cancelling sends nothing.
6. Show the result, then submit. On error, show the reason and what to do.

**Offline:** the service worker caches the app and the latest data files. It must never cache `/speed/*` or `/v1/*`, and must not register inside the Android app.

## 7. Speed test

### 7.1 Interface

```ts
export interface SpeedProvider {
  readonly id: 'cf_worker' | 'mlab_ndt7';
  run(profile: 'full' | 'light', on: (p: Progress) => void, signal: AbortSignal): Promise<SpeedResult>;
}
export interface SpeedResult {
  downMbps: number; upMbps: number; latencyMs: number;
  downCapped: boolean; upCapped: boolean;
  serverCode: string | null; bytesUsed: number;
}
```

Kotlin has the same interface.

### 7.2 Endpoints

**`GET /speed/down?bytes=N`**
- `N` must be 0, 100000, 1000000, 10000000 or 25000000. Anything else is 400.
- For 0, return an empty body (used for latency).
- Otherwise stream a pre-built random file through the Workers static assets binding with `run_worker_first`. Do not generate bytes in code; the CPU limit is 10 ms.
- The build script creates the random files. They must not be compressible.

**`POST /speed/up`:** read and discard the body, at most 10 MB, and reply with the byte count.

**Headers on both:**

| Header | Value |
|---|---|
| `Access-Control-Allow-Origin` | The matching allowed origin |
| `Timing-Allow-Origin` | Same origin. **Required**, or the browser hides the timings |
| `Cache-Control` | `no-store, no-transform` |
| `X-Server-Code` | `request.cf.colo`, listed in `Access-Control-Expose-Headers` |

### 7.3 Web client

Use `@cloudflare/speedtest` with these settings. This exact setup ran against a local Worker in Chromium. It made 21 requests and sent nothing to any other host *(tested)*.

```ts
new SpeedTest({
  autoStart: false,
  measurementTargets: [endpoints.speedOrigin],
  measurementDownloadPath: '/speed/down',
  measurementUploadPath: '/speed/up',
  logAimApiUrl: null,            // required: otherwise results go to Cloudflare
  logMeasurementApiUrl: null,
  measureDownloadLoadedLatency: false,
  measureUploadLoadedLatency: false,
  bandwidthFinishRequestDuration: 1000,
  abortRequestDuration: 15000,
  abortTestDuration: 40000,
  measurements: profiles.full,
});
```

Read `getSummary()`. Its speeds are in bits per second; divide by 1,000,000. Get the server code from a separate `/speed/down?bytes=0` request.

### 7.4 Profiles (`speed_profiles.json`)

| Step | `full` (manual) | `light` (background) |
|---|---|---|
| Latency | 6 | 5 |
| Download | 2×100 KB, 3×1 MB, 2×10 MB, 1×25 MB | 1×100 KB, 2×1 MB, 1×10 MB |
| Upload | 2×100 KB, 3×1 MB, 2×10 MB | 1×100 KB, 2×1 MB, 1×5 MB |
| Most data used | About 72 MB | About 20 MB |

Both stop growing in a direction once a request takes 1 second or longer, so slow networks use far less.

**Capped:** a direction is capped when its largest configured request finished in under 1 second. The link was then too fast for the test to measure fully, and the UI says "at least". For `full`, that starts at about 200 Mbps down and 80 Mbps up.

### 7.5 Android client

- Implement the same steps over HTTP with OkHttp, in one small class. No WebSocket client is needed.
- Speed of one request = `bytes × 8 / transfer time`. The result is the 90th percentile across requests longer than 10 ms, matching the web library.
- Send every request through the tested Wi-Fi network's own socket factory, so a test can never move to mobile data.
- **Parity check:** against the same throttled local server at 10, 50 and 150 Mbps, web and Android results must be within 10% of each other.

## 8. Android app (`/android-app`)

### 8.1 Basics

- `minSdk 26`, `compileSdk 37`, `targetSdk 36`. Raise the target after reading the Android 17 behaviour changes.
- Allowed: AndroidX, Room, WorkManager, OkHttp 5, kotlinx.serialization, coroutines. Do not use `security-crypto` (deprecated); use Android Keystore directly.
- A Gradle task fails the build if any Google Play Services or Firebase artifact is present.
- The app ID is permanent. Choose it before the first public build, using a name you control such as `io.github.<owner>.openspotatlas`.

### 8.2 Web shell

- Serve the bundled site with `WebViewAssetLoader` at `https://appassets.androidplatform.net/assets/www/index.html`. No `file://` URLs.
- Connect web and native with `WebViewCompat.addWebMessageListener`, allowing only `https://appassets.androidplatform.net`. Do not use `addJavascriptInterface`.
- Block navigation to any other origin inside the WebView. Open links in the browser.
- If the WebView is too old for message listeners, show a message asking the user to update it.

Messages are JSON: `{id, method, params}` with reply `{id, result}` or `{id, error}`.

| Method | Purpose |
|---|---|
| `getStatus` | Permissions, consent, collector state, last test |
| `runManualTest {venueId, lat, lng, radius}` | Runs `full`, sends `progress` events, returns the result |
| `cancelTest` | Stops the test; nothing is sent |
| `linkCurrentPlace {venueId, name, lat, lng, radius, limitedQuota}` | Starts repeat tests after a manual test |
| `listPlaces`, `pausePlace`, `resumePlace`, `removePlace` | Manage linked places. Never returns Wi-Fi names or IDs |
| `setCollectorEnabled` | Master switch, off by default |
| `requestBackgroundPermission` | Opens the explanation screen first |
| `deleteAllLocalData` | Wipes the database and the device secret |

### 8.3 Reading the Wi-Fi network

- Android 12 and later: register a `NetworkCallback` with `FLAG_INCLUDE_LOCATION_INFO` and wait up to 10 seconds. **`getNetworkCapabilities()` removes this data.**
- Android 8 to 11: use `WifiManager.connectionInfo`.
- Stop with `NO_WIFI_ID` if the BSSID is null or `02:00:00:00:00:00`, or the name is empty or `<unknown ssid>`. Treating a placeholder as real would make every network look the same.
- Store only `HMAC(Keystore key, value)` of names and BSSIDs, on the phone.

A network is **usable** when it is Wi-Fi, validated, unmetered and not a VPN.

### 8.4 Linking a place

1. The user runs a manual test at a venue. This checks the location and network.
2. The app asks: "Keep this place up to date? We'll re-test it about once a week when you're here, using up to 20 MB each time."
3. If yes, explain background location, then request the permission.
4. Save the venue ID, its position and radius, the network name HMAC and the BSSID HMAC.

Venues with a data or time limit cannot be linked.

### 8.5 Collector

A `WorkManager` job runs every 15 minutes, only on unmetered networks with the battery not low.

| Step | Check | If it fails |
|---|---|---|
| 1 | Collector on, consent current, a usable network | Stop |
| 2 | Network name matches a linked, active place | Stop. **Record nothing** |
| 3 | The BSSID is already known for that place. If so, skip step 4 | Go to step 4 |
| 4 | New BSSID: one location fix (15 s limit) is inside the venue radius. If so, remember the BSSID | Stop, including when there is no fix |
| 5 | Night check (§8.6) | Pause the place |
| 6 | No test here in 7 days, and fewer than 2 background tests today | Stop |
| 7 | Schedule a second check in 6 minutes, plus a random 0-3 minutes | |
| 8 | Same place and network at the second check | Reset |
| 9 | Run `light`, submit as `android_bg`, record the day | Retry at most once, on another day |

Step 4 matters twice. Chains use the same Wi-Fi name in every branch, and one venue often has several routers.

Use `LocationManagerCompat.getCurrentLocation`. The plain version needs Android 11.

The decision logic must be a pure Kotlin function that takes the current facts and returns an action, so every row above can be unit tested.

### 8.6 Night check

If a linked network is seen for 4 hours or more between 00:00 and 07:00, or on 3 different nights within 14 days, pause the place. Then ask: "Is this your home? We've stopped testing it." Resuming is allowed and turns this check off for that place.

Night sightings are stored only for linked places and deleted after 14 days.

### 8.7 F-Droid

- F-Droid builds from source, so the recipe must build the web app too. Do not ship a pre-built `dist`.
- Aim for a reproducible build. Keep store text in `fastlane/metadata/android/` in Turkish and English.
- Check whether the `NonFreeNet` label applies, since the API runs on Cloudflare.

## 9. Privacy

### 9.1 What is kept

| Data | Where | How long |
|---|---|---|
| Speed, day, part of day, venue, network number, server code, reporter ID | D1 | 180 days |
| Tag votes and reporter ID | D1 | 180 days, as long as scoring uses them |
| Owner contact | D1 | 30 days after a decision, 90 at most |
| Device secret, linked places, night sightings | The phone or browser | Until deleted; sightings 14 days |
| IP address, exact time, coordinates, Wi-Fi name or ID | **Not stored by us** | |

Cloudflare keeps restorable copies of the database for 7 more days on the free plan.

Create the database in the EU (`"jurisdiction": "eu"` in `wrangler.jsonc`, or `wrangler d1 create openspot-atlas --jurisdiction eu` by hand). It cannot be moved later.

Reporter IDs are pseudonymous personal data under KVKK and GDPR. Say so.

### 9.2 Consent text must cover

- What is measured and roughly how much data it uses.
- That Cloudflare carries the test and so sees the IP address.
- What is published: scores per venue, never individual tests.
- That location is checked once and not stored.
- For background tests: when they run and how to stop them.

`PRIVACY_POLICY.md` must be public before the first real submission, in Turkish and English. Have someone who knows KVKK review it, including the transfer of data abroad. The app links it once `apiBase` is set, and the audit fails if it is still a draft by then.

## 10. Acceptance numbers *(proposed)*

| Item | Target |
|---|---|
| First load on 4G, cached tiles excluded | ≤ 1.2 MB, map usable in 4 s |
| Filter change with 20,000 venues | ≤ 100 ms |
| Speed endpoint CPU, 99th percentile, deployed | < 10 ms |
| Collector battery use | < 1% a day, measured on 2 phones |
| Tests on unlinked networks | 0 |

## 11. Still to decide

| Question | Default | Needed by |
|---|---|---|
| Speed test method | Cloudflare endpoint | Stage 2 |
| Launch district | Kadıköy | Stage 2 |
| Licence for our own scores | CC BY 4.0 | Stage 2 |
| Domain | None; use `github.io` and `workers.dev` | Public launch, and no later than the Android release |
| Final name and Android app ID | OpenSpot Atlas | Stage 3 |

`pages.dev` was blocked across Türkiye in November 2025. Do not use it as the main address. Nothing similar was found for `workers.dev`, but it is also a shared domain, so an own domain is safer.

## Appendix A: M-Lab, if the home tests favour it

- Discover servers with `GET https://locate.measurementlab.net/v2/nearest/ndt/ndt7?client_name=openspot-atlas&client_version=1.0.0`. Use the `wss:///ndt/v7/download` and `wss:///ndt/v7/upload` entries of the first result; try the next result on failure.
- Handle both 429 and 204 as "try later".
- Web: `@m-lab/ndt7`. Android: an OkHttp WebSocket client with `Sec-WebSocket-Protocol: net.measurementlab.ndt.v7`. Messages are 1 KB to 16 MB; start uploads at 8 KB.
- M-Lab allows automated clients at most 4 tests a day at random times, forbids rewards, and requires a published privacy policy.
- M-Lab **publishes the IP address of every test**. The consent text, privacy policy and rule 3 wording must then change.
- The nearest servers are in Sofia and Athens. Label results with the server city.
- Early-stopped background tests must be marked capped.
- Write to M-Lab before enabling background tests.
