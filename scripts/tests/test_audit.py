"""Every check must fail on a bad example, pass on a good one, and skip when absent."""

import json
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SCRIPTS))
import audit_invariants as audit  # noqa: E402

GOOD_TABLES = """
CREATE TABLE venues (
  id TEXT PRIMARY KEY,
  lat REAL NOT NULL,
  lng REAL NOT NULL
) WITHOUT ROWID;
CREATE TABLE measurements (
  venue_id TEXT NOT NULL,
  down_mbps REAL NOT NULL CHECK (down_mbps > 0),
  PRIMARY KEY (venue_id)
) WITHOUT ROWID;
"""
ALLOWED = json.loads((SCRIPTS.parent / "shared/contracts/catalog_fields.json").read_text())


def catalogue(**changes):
    data = {
        "version": 1,
        "venue_fields": ALLOWED["venue_fields"],
        "datasets": [{"name": "meta", "licence": "CDLA-Permissive-2.0"}],
        "venues": [["v_1", "A", 41.0, 29.0, 0, 1]],
    }
    return json.dumps({**data, **changes})


def bad_column(table: str, column: str) -> str:
    return f"CREATE TABLE {table} (\n  venue_id TEXT,\n  {column} TEXT\n);\n"


SQL = "worker-api/migrations/0001_init.sql"
CATALOGUE = "pipeline/dist/x.catalog.v1.json"
FIELDS = "shared/contracts/catalog_fields.json"
FIELDS_TEXT = json.dumps(ALLOWED)

CASES = [
    (
        audit.check_policy_ready,
        {
            "shared/config/endpoints.json": '{"apiBase": "https://api.example"}',
            "PRIVACY_POLICY.md": "Contact: [us](mailto:a@example.com)",
        },
        {"shared/config/endpoints.json": '{"apiBase": "https://api.example"}'},
    ),
    (
        audit.check_policy_ready,
        {
            "shared/config/endpoints.json": '{"apiBase": "https://api.example"}',
            "PRIVACY_POLICY.md": "Contact: [us](mailto:a@example.com)",
        },
        {
            "shared/config/endpoints.json": '{"apiBase": "https://api.example"}',
            "PRIVACY_POLICY.md": "**DRAFT**",
        },
    ),
    (
        audit.check_policy_ready,
        {
            "shared/config/endpoints.json": '{"apiBase": "https://api.example"}',
            "PRIVACY_POLICY.md": "Contact: [us](mailto:a@example.com)",
        },
        {
            "shared/config/endpoints.json": '{"apiBase": "https://api.example"}',
            "PRIVACY_POLICY.md": "Contact: **[EMAIL]**",
        },
    ),
    (
        audit.check_request_logs_off,
        {"worker-api/wrangler.jsonc": '{\n  // note\n  "observability": { "enabled": false }\n}'},
        {"worker-api/wrangler.jsonc": '{ "name": "api" }'},
    ),
    (
        audit.check_request_logs_off,
        {"worker-api/wrangler.jsonc": '{ "observability": { "enabled": false } }'},
        {
            "worker-api/wrangler.jsonc": '{\n  // "observability": { "enabled": false }\n'
            '  "observability": { "enabled": true }\n}'
        },
    ),
    (
        audit.check_request_logs_off,
        {"worker-api/wrangler.jsonc": '{ "observability": { "enabled": false } }'},
        {
            "worker-api/wrangler.jsonc": '{ "observability": { "enabled": false, '
            '"logs": { "enabled": true } } }'
        },
    ),
    (audit.check_no_passwords, {SQL: GOOD_TABLES}, {SQL: bad_column("venues", "wifi_password")}),
    (
        audit.check_no_passwords,
        {"shared/contracts/api_types.ts": "// no password here\ninterface A { note: string }"},
        {"shared/contracts/api_types.ts": "interface A {\n  wifiPassword?: string;\n}"},
    ),
    (audit.check_no_identifiers, {SQL: GOOD_TABLES}, {SQL: bad_column("measurements", "bssid_salted_hash")}),
    (
        audit.check_no_identifiers,
        {"shared/contracts/api_types.ts": "interface A { machine: string }"},
        {"shared/contracts/api_types.ts": "interface A { knownSsid: string }"},
    ),
    (audit.check_no_stored_position, {SQL: GOOD_TABLES}, {SQL: bad_column("measurements", "lat")}),
    (
        audit.check_no_stored_position,
        {SQL: GOOD_TABLES},
        {SQL: GOOD_TABLES, "worker-api/migrations/0002.sql": "ALTER TABLE tag_votes ADD COLUMN ip TEXT;"},
    ),
    (
        audit.check_no_ip_logging,
        {"worker-api/src/index.ts": "console.error('failed', code);"},
        {"worker-api/src/index.ts": "console.log(\n  'x', req.headers.get('CF-Connecting-IP'),\n);"},
    ),
    (
        audit.check_no_google_services,
        {"android-app/app/build.gradle.kts": 'val banned = listOf("com.google.android.gms")'},
        {"android-app/app/build.gradle.kts": 'implementation("com.google.android.gms:play-services:21")'},
    ),
    (
        audit.check_no_hard_coded_addresses,
        {"web-app/src/a.ts": "const a = 1;", "web-app/src/a.test.ts": "const u = 'https://x.test'"},
        {"web-app/src/a.ts": "const u = 'https://example.com'"},
    ),
    (
        audit.check_speed_library_reporting,
        {"web-app/src/s.ts": "new SpeedTest({ logAimApiUrl: null })"},
        {"web-app/src/s.ts": "new SpeedTest({ autoStart: false })"},
    ),
    (
        audit.check_catalogue_licences,
        {CATALOGUE: catalogue(), FIELDS: FIELDS_TEXT},
        {CATALOGUE: catalogue(district_of="abc"), FIELDS: FIELDS_TEXT},
    ),
    (
        audit.check_catalogue_licences,
        {CATALOGUE: catalogue(), FIELDS: FIELDS_TEXT},
        {
            CATALOGUE: catalogue(datasets=[{"name": "OpenStreetMap", "licence": "ODbL-1.0"}]),
            FIELDS: FIELDS_TEXT,
        },
    ),
]


def write(root: Path, files: dict[str, str]) -> Path:
    for name, text in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    return root


@pytest.mark.parametrize(("check", "good", "bad"), CASES)
def test_check_passes_good_and_fails_bad(tmp_path, check, good, bad):
    assert check(write(tmp_path / "good", good)) == []
    assert check(write(tmp_path / "bad", bad))


@pytest.mark.parametrize("check", [c for _, c in audit.CHECKS])
def test_check_skips_when_module_is_absent(tmp_path, check):
    assert check(tmp_path) is None


def test_exit_code_reports_failure(tmp_path):
    write(tmp_path, {SQL: bad_column("measurements", "ip")})
    result = subprocess.run(
        [SCRIPTS / "audit_invariants.sh", "--root", tmp_path], capture_output=True, text=True, check=False
    )
    assert result.returncode == 1
    assert "FAIL  No stored IP address or position" in result.stdout


def test_every_check_has_a_failing_example():
    assert {c for c, _, _ in CASES} == {c for _, c in audit.CHECKS}
