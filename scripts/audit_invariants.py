"""Structural checks for the project's hard rules.

Each check looks at structure (column names, field names, dependencies), not at
words, because the interface may legitimately say "no password needed".

A check returns a list of problems, or None when its module does not exist yet.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections.abc import Callable, Iterable
from pathlib import Path

PASSWORD_WORDS = {"password", "passphrase", "psk", "wpa"}
IDENTIFIER_WORDS = {"bssid", "ssid", "mac", "imei"}
IDENTIFIER_PHRASES = {"android_id"}
POSITION_COLUMNS = {"ip", "ip_hash", "lat", "lng", "latitude", "longitude"}
PRIVATE_TABLES = ("measurements", "tag_votes")

SOURCE_DIRS = (
    "pipeline/src",
    "web-app/src",
    "worker-api/src",
    "snapshot/src",
    "android-app/app/src/main",
    "scripts",
)
SOURCE_SUFFIXES = {".py", ".ts", ".tsx", ".js", ".mjs", ".css", ".html", ".kt", ".kts", ".sh"}

Check = Callable[[Path], "list[str] | None"]


def words(name: str) -> list[str]:
    """Split snake_case and camelCase names into lowercase words."""
    spaced = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", name)
    return [w for w in spaced.lower().split("_") if w]


def sql_tables(root: Path) -> dict[str, set[str]] | None:
    folder = root / "worker-api" / "migrations"
    if not folder.is_dir():
        return None
    tables: dict[str, set[str]] = {}
    for file in sorted(folder.glob("*.sql")):
        text = re.sub(r"--[^\n]*", "", file.read_text(encoding="utf-8"))
        create = r"CREATE TABLE\s+(?:IF NOT EXISTS\s+)?(\w+)\s*\((.*?)\n\)"
        for name, body in re.findall(create, text, re.S | re.I):
            columns = re.findall(r"^\s*(\w+)\s+(?:TEXT|REAL|INTEGER|BLOB|NUMERIC)\b", body, re.M | re.I)
            tables.setdefault(name.lower(), set()).update(c.lower() for c in columns)
        for name, column in re.findall(r"ALTER TABLE\s+(\w+)\s+ADD\s+(?:COLUMN\s+)?(\w+)", text, re.I):
            tables.setdefault(name.lower(), set()).add(column.lower())
    return tables


def api_fields(root: Path) -> set[str] | None:
    file = root / "shared" / "contracts" / "api_types.ts"
    if not file.is_file():
        return None
    text = re.sub(r"/\*.*?\*/|//[^\n]*", "", file.read_text(encoding="utf-8"), flags=re.S)
    return set(re.findall(r"(?:^|[{;,])\s*(\w+)\??\s*:", text, re.M))


def named_things(root: Path) -> list[tuple[str, str]] | None:
    tables, fields = sql_tables(root), api_fields(root)
    if tables is None and fields is None:
        return None
    found = [(f"table {t}", c) for t, cols in (tables or {}).items() for c in sorted(cols)]
    return found + [("api_types.ts", f) for f in sorted(fields or ())]


def check_no_passwords(root: Path) -> list[str] | None:
    names = named_things(root)
    if names is None:
        return None
    return [
        f"{where}: field '{n}' looks like a password" for where, n in names if PASSWORD_WORDS & set(words(n))
    ]


def check_no_identifiers(root: Path) -> list[str] | None:
    names = named_things(root)
    if names is None:
        return None
    return [
        f"{where}: field '{n}' identifies a router or phone"
        for where, n in names
        if IDENTIFIER_WORDS & set(words(n)) or any(p in "_".join(words(n)) for p in IDENTIFIER_PHRASES)
    ]


def check_no_stored_position(root: Path) -> list[str] | None:
    tables = sql_tables(root)
    if tables is None:
        return None
    return [
        f"table {t}: column '{c}' stores an IP address or position"
        for t in PRIVATE_TABLES
        for c in sorted(tables.get(t, set()) & POSITION_COLUMNS)
    ]


def check_no_ip_logging(root: Path) -> list[str] | None:
    folder = root / "worker-api" / "src"
    if not folder.is_dir():
        return None
    risky = re.compile(r"cf-connecting-ip|\.cf\b|\bbody\b|\blat\b|\blng\b|\bip\b", re.I)
    problems = []
    for file in sorted(folder.rglob("*.ts")):
        text = file.read_text(encoding="utf-8")
        for call in re.finditer(r"console\.\w+\((.*?)\)\s*;", text, re.S):
            if risky.search(call.group(1)):
                line = text.count("\n", 0, call.start()) + 1
                problems.append(
                    f"{file.relative_to(root)}:{line}: log call may include an IP address, body or position"
                )
    return problems


def check_request_logs_off(root: Path) -> list[str] | None:
    """Cloudflare's own logs are on by default and keep headers, including the visitor's IP address."""
    file = root / "worker-api" / "wrangler.jsonc"
    if not file.is_file():
        return None
    text = re.sub(r"^\s*//.*$", "", file.read_text(encoding="utf-8"), flags=re.M)
    blocks = re.findall(r'"observability"\s*:\s*(\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})', text)
    if blocks and all(re.fullmatch(r'\{\s*"enabled"\s*:\s*false\s*,?\s*\}', block) for block in blocks):
        return []
    return [
        f'{file.relative_to(root)}: must contain "observability": {{ "enabled": false }} and nothing more'
    ]


def check_policy_ready(root: Path) -> list[str] | None:
    """The owner form collects contact details as soon as the API has an address."""
    endpoints = root / "shared" / "config" / "endpoints.json"
    if not endpoints.is_file() or not json.loads(endpoints.read_text(encoding="utf-8")).get("apiBase"):
        return None
    policy = root / "PRIVACY_POLICY.md"
    if not policy.is_file():
        return ["PRIVACY_POLICY.md: missing, but apiBase is set"]
    text = policy.read_text(encoding="utf-8")
    problems = [f"PRIVACY_POLICY.md: still says {w}" for w in ("TASLAK", "DRAFT") if w in text]
    gaps = re.findall(r"\[[^\[\]]+\](?![(\[])", text)
    return problems + [f"PRIVACY_POLICY.md: {gap} is not filled in" for gap in gaps]


def check_no_google_services(root: Path) -> list[str] | None:
    folder = root / "android-app"
    if not folder.is_dir():
        return None
    banned = re.compile(r"com\.google\.(?:android\.gms|firebase)|com\.google\.gms")
    declares = re.compile(
        r"implementation|\bapi\b|classpath|compileOnly|runtimeOnly|\bid\b|module\s*=|group\s*="
    )
    problems = []
    for pattern in ("*.gradle.kts", "*.gradle", "*.toml"):
        for file in sorted(folder.rglob(pattern)):
            for number, line in enumerate(file.read_text(encoding="utf-8").splitlines(), 1):
                if banned.search(line) and declares.search(line):
                    problems.append(f"{file.relative_to(root)}:{number}: Google services dependency")
    return problems


def source_files(root: Path) -> Iterable[Path]:
    for folder in SOURCE_DIRS:
        base = root / folder
        if not base.is_dir():
            continue
        for file in sorted(base.rglob("*")):
            relative = file.relative_to(root).as_posix()
            is_test = re.search(r"(^|/)(tests?|fixtures|e2e|node_modules)/|\.(test|spec)\.", relative)
            if file.suffix in SOURCE_SUFFIXES and file.is_file() and not is_test:
                yield file


def check_no_hard_coded_addresses(root: Path) -> list[str] | None:
    files = [f for f in source_files(root) if f.name != "audit_invariants.py"]
    if not files:
        return None
    return [
        f"{file.relative_to(root)}:{number}: address belongs in shared/config/endpoints.json"
        for file in files
        for number, line in enumerate(file.read_text(encoding="utf-8").splitlines(), 1)
        if re.search(r"(?:https|wss|s3)://", line)
    ]


def check_speed_library_reporting(root: Path) -> list[str] | None:
    folder = root / "web-app" / "src"
    if not folder.is_dir():
        return None
    users = [
        f for f in source_files(root) if re.search(r"new\s+SpeedTest\s*\(", f.read_text(encoding="utf-8"))
    ]
    if not users:
        return None
    return [
        f"{f.relative_to(root)}: SpeedTest is created without 'logAimApiUrl: null'"
        for f in users
        if not re.search(r"logAimApiUrl\s*:\s*null", f.read_text(encoding="utf-8"))
    ]


def catalogue_problems(data: dict, allowed: dict) -> list[str]:
    problems = [f"unexpected field '{k}'" for k in data if k not in allowed["top"]]
    if data.get("venue_fields") != allowed["venue_fields"]:
        problems.append("venue_fields differs from the allowed list")
    if any(len(v) != len(allowed["venue_fields"]) for v in data.get("venues", [])):
        problems.append("a venue has extra or missing values")
    for dataset in data.get("datasets", []):
        if dataset.get("licence") not in allowed["licences"]:
            problems.append(f"dataset '{dataset.get('name')}' has licence '{dataset.get('licence')}'")
    return problems


def check_catalogue_licences(root: Path) -> list[str] | None:
    allowed_file = root / "shared" / "contracts" / "catalog_fields.json"
    files = [f for f in sorted(root.rglob("*.catalog.v1.json")) if "node_modules" not in f.parts]
    if not allowed_file.is_file() or not files:
        return None
    allowed = json.loads(allowed_file.read_text(encoding="utf-8"))
    return [
        f"{file.relative_to(root)}: {problem}"
        for file in files
        for problem in catalogue_problems(json.loads(file.read_text(encoding="utf-8")), allowed)
    ]


CHECKS: list[tuple[str, Check]] = [
    ("No password fields", check_no_passwords),
    ("No router or phone identifiers sent", check_no_identifiers),
    ("No stored IP address or position", check_no_stored_position),
    ("No IP address logging", check_no_ip_logging),
    ("Cloudflare request logs off", check_request_logs_off),
    ("Privacy policy finished before the API is online", check_policy_ready),
    ("No Google services", check_no_google_services),
    ("No hard-coded addresses", check_no_hard_coded_addresses),
    ("Speed library reporting off", check_speed_library_reporting),
    ("Catalogue licence separation", check_catalogue_licences),
]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parent.parent)
    root = parser.parse_args().root.resolve()
    failed = False
    for name, check in CHECKS:
        problems = check(root)
        if problems is None:
            print(f"SKIP  {name} (nothing to check yet)")
        elif problems:
            failed = True
            print(f"FAIL  {name}")
            for problem in problems:
                print(f"      {problem}")
        else:
            print(f"ok    {name}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
