"""Builds the published venue files.

python -m src.export --region istanbul --out dist
python -m src.export --region istanbul --offline --out dist
"""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import hashlib
import json
import shutil
import sys
from collections import Counter
from collections.abc import Sequence
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import httpx

from . import districts as district_lookup
from . import fetch_ibb, fetch_osm, fetch_overture
from .carry_forward import Missing, State, above_cutoff, carry_forward
from .config import PIPELINE, Region, catalog_fields, enums, load_region
from .dedupe import PlaceIndex, merge
from .fetch_osm import OsmPlace
from .fetch_overture import District
from .model import Skipped, Venue

VERSION = 1
CATALOG_LIMIT_KB = 600
SEED_ROWS_PER_FILE = 80_000
SEED_ROWS_PER_STATEMENT = 500
SMALLEST_SHARE_OF_PREVIOUS = 0.8
OFFLINE_DATE = "2026-01-01"
DISTRICT_CODES = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
NO_DISTRICT = "."


class LicenceError(Exception):
    """Data with the wrong licence was about to reach the main catalogue."""


@dataclass(slots=True)
class Inputs:
    release: str
    date: str
    places: list[dict[str, Any]]
    districts: list[District]
    updated_at: str = f"{OFFLINE_DATE}T00:00:00Z"
    osm: list[OsmPlace] = field(default_factory=list)
    ibb: list[Venue] = field(default_factory=list)
    skipped: list[Skipped] = field(default_factory=list)


@dataclass(slots=True)
class Previous:
    venues: list[Venue] = field(default_factory=list)
    state: State = field(default_factory=State)


# --- reading -----------------------------------------------------------------


def read_live(region: Region, raw: Path) -> Inputs:
    release = fetch_overture.fetch_newest_release()
    db = fetch_overture.connect()
    places = fetch_overture.fetch_place_rows(db, release, region)
    districts = fetch_overture.fetch_districts(db, release, region)
    raw.mkdir(parents=True, exist_ok=True)
    save_gzip(raw / f"overture-places-{release}.json.gz", places)

    now = dt.datetime.now(dt.UTC)
    today = now.astimezone(ZoneInfo(region.timezone)).date().isoformat()
    inputs = Inputs(release, today, places, districts, updated_at=now.strftime("%Y-%m-%dT%H:%M:%SZ"))
    try:
        inputs.osm = fetch_osm.parse(fetch_osm.fetch(region, raw / f"overpass-{today}.json"), region)
    except (httpx.HTTPError, ValueError) as error:
        # Reuse the last good copy, so venues only OSM knows do not come and go.
        if saved := sorted(raw.glob("overpass-*.json")):
            inputs.osm = fetch_osm.parse(json.loads(saved[-1].read_text(encoding="utf-8")), region)
            inputs.skipped.append(Skipped("osm_places", f"used the saved copy {saved[-1].name}: {error}"))
        else:
            inputs.skipped.append(Skipped("osm_places", str(error)))
    try:
        inputs.ibb = fetch_ibb.fetch(region, PIPELINE / "input")
    except (httpx.HTTPError, ValueError, KeyError) as error:
        inputs.skipped.append(Skipped("ibb", str(error)))
    return inputs


def read_offline(region: Region, folder: Path) -> Inputs:
    release, places, districts = fetch_overture.load_offline(folder)
    osm = json.loads((folder / "overpass.json").read_text(encoding="utf-8"))
    rows = fetch_ibb.read_rows((folder / "ibb_wifi.csv").read_bytes(), "csv")
    return Inputs(
        release,
        OFFLINE_DATE,
        places,
        districts,
        osm=fetch_osm.parse(osm, region),
        ibb=fetch_ibb.parse(rows, region),
    )


def read_previous(folder: Path | None, region: Region) -> Previous:
    """Load the last published catalogue, if there is one."""
    if folder is None or not (file := folder / f"{region.slug}.catalog.v1.json").exists():
        return Previous()
    data = json.loads(file.read_text(encoding="utf-8"))
    names = [(d["name"], d["licence"]) for d in data["datasets"]]
    venues = [
        Venue(
            source_key="",
            id=venue_id,
            name=name,
            lat=lat,
            lng=lng,
            category=data["categories"][category],
            datasets=dict(pair for bit, pair in enumerate(names) if mask >> bit & 1),
        )
        for venue_id, name, lat, lng, category, mask in data["venues"]
    ]
    state_file = folder / f"{region.slug}.state.v1.json"
    if not state_file.exists():
        return Previous(venues)
    state = json.loads(state_file.read_text(encoding="utf-8"))
    return Previous(venues, State(state["aliases"], {k: Missing(**v) for k, v in state["missing"].items()}))


# --- building ----------------------------------------------------------------


def select_venues(
    inputs: Inputs, previous: Previous, community_ids: set[str], region: Region
) -> tuple[list[Venue], State]:
    known = {v.id for v in previous.venues}
    accepted = fetch_overture.to_venues(inputs.places, region)
    candidates = above_cutoff(accepted, known, region)
    current, merged = merge(candidates, known)
    refused = fetch_overture.refused_ids(inputs.places, accepted, community_ids)
    venues, state = carry_forward(
        current, previous.venues, previous.state, merged, community_ids, refused, inputs.release, region
    )
    if len(venues) < SMALLEST_SHARE_OF_PREVIOUS * len(previous.venues):
        raise SystemExit(
            f"Only {len(venues)} venues, down from {len(previous.venues)}. Something is probably wrong "
            "with the source. Run without --previous if this is expected."
        )
    return sorted(venues, key=lambda v: (v.lat, v.lng, v.id)), state


def catalog_id(venues: Sequence[Venue]) -> str:
    """Identifies this exact list, so files that depend on its order can check it."""
    return hashlib.sha256("\n".join(v.id for v in venues).encode()).hexdigest()[:12]


def build_catalog(venues: Sequence[Venue], state: State, inputs: Inputs, region: Region) -> dict[str, Any]:
    datasets = sorted({pair for v in venues for pair in v.datasets.items()})
    bit = {pair: 1 << i for i, pair in enumerate(datasets)}
    counts = Counter(pair for v in venues for pair in v.datasets.items())
    categories = enums()["category"]
    licences = sorted({licence for _, licence in datasets})
    catalog = {
        "version": VERSION,
        "region": region.slug,
        "release": inputs.release,
        "generated_at": inputs.date,
        "catalog_id": catalog_id(venues),
        "licence": " AND ".join(licences),
        "default_radius_m": region.default_radius_m,
        "radius_m": region.radius_m,
        "categories": categories,
        "datasets": [{"name": n, "licence": li, "venues": counts[(n, li)]} for n, li in datasets],
        "venue_fields": catalog_fields()["venue_fields"],
        "missing_since": {k: m.since for k, m in sorted(state.missing.items())},
        "venues": [
            [
                v.id,
                v.name,
                v.lat,
                v.lng,
                categories.index(v.category),
                sum(bit[p] for p in v.datasets.items()),
            ]
            for v in venues
        ],
    }
    check_catalog(catalog)
    return catalog


def check_catalog(catalog: dict[str, Any]) -> None:
    """Stop the build if anything but the permitted fields and licences got in."""
    allowed = catalog_fields()
    if extra := set(catalog) - set(allowed["top"]):
        raise LicenceError(f"unexpected catalogue fields: {sorted(extra)}")
    if any(len(v) != len(allowed["venue_fields"]) for v in catalog["venues"]):
        raise LicenceError("a venue has extra or missing values")
    for dataset in catalog["datasets"]:
        if dataset["licence"] not in allowed["licences"]:
            raise LicenceError(f"dataset '{dataset['name']}' has licence '{dataset['licence']}'")


def build_osm(venues: Sequence[Venue], inputs: Inputs, region: Region) -> tuple[dict[str, Any], list[Venue]]:
    """The ODbL file: districts for every venue, Wi-Fi hints, and places only OSM knows."""
    index = PlaceIndex(venues)
    wifi: dict[str, str] = {}
    extra: list[OsmPlace] = []
    extra_index = PlaceIndex()
    for place in sorted(inputs.osm, key=lambda p: p.venue.id):
        if match := index.match(place.venue, other_source=True):
            if place.wifi:
                wifi[match.id] = place.wifi
        elif not extra_index.match(place.venue):
            extra_index.add(place.venue)
            extra.append(place)

    names = [d.name for d in inputs.districts]
    if len(names) > len(DISTRICT_CODES):
        raise ValueError("more districts than district codes")
    codes = [
        NO_DISTRICT if i is None else DISTRICT_CODES[i]
        for i in district_lookup.assign(venues, inputs.districts)
    ]
    extra_venues = [p.venue for p in extra]
    extra_districts = district_lookup.assign(extra_venues, inputs.districts)
    categories = enums()["category"]
    data = {
        "version": VERSION,
        "region": region.slug,
        "generated_at": inputs.date,
        "licence": "ODbL-1.0",
        "attribution": "© OpenStreetMap contributors",
        "catalog_id": catalog_id(venues),
        "districts": names,
        "district_codes": DISTRICT_CODES,
        "district_of": "".join(codes),
        "categories": categories,
        "wifi": dict(sorted(wifi.items())),
        "venue_fields": ["id", "name", "lat", "lng", "category", "wifi", "district"],
        "venues": [
            [
                p.venue.id,
                p.venue.name,
                p.venue.lat,
                p.venue.lng,
                categories.index(p.venue.category),
                p.wifi,
                d,
            ]
            for p, d in zip(extra, extra_districts, strict=True)
        ],
    }
    return data, extra_venues


def build_ibb(inputs: Inputs, region: Region) -> dict[str, Any]:
    return {
        "version": VERSION,
        "region": region.slug,
        "generated_at": inputs.date,
        "licence": region.ibb_licence,
        "attribution": "İstanbul Büyükşehir Belediyesi",
        "venue_fields": ["id", "name", "lat", "lng"],
        "venues": [
            [v.id, v.name, v.lat, v.lng] for v in sorted(inputs.ibb, key=lambda v: (v.lat, v.lng, v.id))
        ],
    }


def chunked(rows: list[str], head: str, tail: str) -> list[str]:
    """Several rows per statement, well below D1's limit of 100 KB for one statement."""
    size = SEED_ROWS_PER_STATEMENT
    return [head + ",\n".join(rows[i : i + size]) + tail for i in range(0, len(rows), size)]


def seed_statements(venues: Sequence[Venue], region: Region) -> list[str]:
    """Upserts that cost nothing for a venue that has not changed."""
    head = "INSERT INTO venues (id, lat, lng, radius_m, active) VALUES\n"
    tail = (
        "\nON CONFLICT(id) DO UPDATE SET lat = excluded.lat, lng = excluded.lng, "
        "radius_m = excluded.radius_m, active = excluded.active\n"
        "WHERE lat IS NOT excluded.lat OR lng IS NOT excluded.lng "
        "OR radius_m IS NOT excluded.radius_m OR active IS NOT excluded.active;\n"
    )
    rows = [f"('{v.id}',{v.lat},{v.lng},{region.radius_for(v.category)},1)" for v in venues]
    return chunked(rows, head, tail)


def alias_statements(state: State) -> list[str]:
    """Replaced IDs. An owner's removal must follow the venue to its new ID, or it would reappear."""
    rows = [f"('{old}','{new}')" for old, new in sorted(state.aliases.items())]
    if not rows:
        return []
    tail = (
        "\nON CONFLICT(old_id) DO UPDATE SET new_id = excluded.new_id WHERE new_id IS NOT excluded.new_id;\n"
    )
    move = (
        "UPDATE OR IGNORE venue_overrides SET venue_id = "
        "(SELECT new_id FROM venue_aliases WHERE old_id = venue_id)\n"
        "WHERE venue_id IN (SELECT old_id FROM venue_aliases);\n"
    )
    return [*chunked(rows, "INSERT INTO venue_aliases (old_id, new_id) VALUES\n", tail), move]


# --- writing -----------------------------------------------------------------


def save_gzip(path: Path, data: Any) -> None:
    path.write_bytes(gzip.compress(json.dumps(data, ensure_ascii=False).encode(), mtime=0))


def save(path: Path, data: Any) -> int:
    """Write compact JSON and return its gzipped size in KB."""
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    path.write_bytes(raw)
    return round(len(gzip.compress(raw, 9, mtime=0)) / 1024)


def write_all(
    inputs: Inputs, previous: Previous, community: set[str], region: Region, out: Path
) -> dict[str, Any]:
    out.mkdir(parents=True, exist_ok=True)
    unpublished = out / "unpublished"
    shutil.rmtree(unpublished, ignore_errors=True)
    unpublished.mkdir()

    venues, state = select_venues(inputs, previous, community, region)
    files: dict[str, dict[str, Any]] = {}
    seeded = list(venues)

    catalog = build_catalog(venues, state, inputs, region)
    size = save(out / f"{region.slug}.catalog.v1.json", catalog)
    if size > CATALOG_LIMIT_KB:
        raise SystemExit(f"The catalogue is {size} KB gzipped; the limit is {CATALOG_LIMIT_KB} KB")
    files["catalog"] = {"path": f"{region.slug}.catalog.v1.json", "gzip_kb": size, "venues": len(venues)}

    osm, osm_only = build_osm(venues, inputs, region)
    size = save(out / f"{region.slug}.osm.v1.json", osm)
    files["osm"] = {"path": f"{region.slug}.osm.v1.json", "gzip_kb": size, "venues": len(osm_only)}
    seeded += osm_only

    if inputs.ibb:
        published = region.ibb_licence is not None
        name = f"{region.slug}.ibb.v1.json"
        size = save((out if published else unpublished) / name, build_ibb(inputs, region))
        if published:
            files["ibb"] = {"path": name, "gzip_kb": size, "venues": len(inputs.ibb)}
            seeded += inputs.ibb
        else:
            reason = (
                f"{len(inputs.ibb)} places built but not published: licence not confirmed in regions.yaml"
            )
            inputs.skipped.append(Skipped("ibb", reason))
    if "ibb" not in files:
        (out / f"{region.slug}.ibb.v1.json").unlink(missing_ok=True)

    save(out / f"{region.slug}.state.v1.json", asdict(state))
    statements = seed_statements(seeded, region) + alias_statements(state)
    per_file = SEED_ROWS_PER_FILE // SEED_ROWS_PER_STATEMENT
    for number, start in enumerate(range(0, len(statements), per_file), 1):
        (unpublished / f"seed_{number:02}.sql").write_text(
            "\n".join(statements[start : start + per_file]), encoding="utf-8"
        )

    manifest = {
        "version": VERSION,
        "region": region.slug,
        "name": region.name,
        "timezone": region.timezone,
        "bbox": region.bbox.as_list(),
        "launch_area": {"name": region.launch_name, "bbox": region.launch_bbox.as_list()},
        "release": inputs.release,
        "updated_at": inputs.updated_at,
        "files": files,
        "skipped": [asdict(s) for s in inputs.skipped],
    }
    (out / f"{region.slug}.manifest.v1.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return manifest


def report(manifest: dict[str, Any], out: Path, region: Region) -> None:
    catalog = json.loads((out / manifest["files"]["catalog"]["path"]).read_text(encoding="utf-8"))
    by_category = Counter(catalog["categories"][v[4]] for v in catalog["venues"])
    launch = sum(region.launch_bbox.contains(v[2], v[3]) for v in catalog["venues"])
    print(
        f"Overture {manifest['release']}: {len(catalog['venues'])} venues, {launch} in {region.launch_name}"
    )
    for category, count in by_category.most_common():
        print(f"  {category:<14}{count:>6}")
    for name, file in manifest["files"].items():
        print(f"File {name}: {file['venues']} venues, {file['gzip_kb']} KB gzipped")
    print(f"Kept although missing from the source: {len(catalog['missing_since'])}")
    for skipped in manifest["skipped"]:
        print(f"SKIPPED {skipped['layer']}: {skipped['reason']}")


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build the venue catalogue.")
    parser.add_argument("--region", required=True)
    parser.add_argument("--out", type=Path, default=Path("dist"))
    parser.add_argument("--offline", action="store_true", help="use the small test fixtures, no network")
    parser.add_argument("--previous", type=Path, help="folder with the last published files")
    parser.add_argument("--community-ids", type=Path, help="JSON list of venue IDs that have tests or tags")
    args = parser.parse_args(argv)

    region = load_region(args.region)
    if args.offline:
        inputs = read_offline(region, PIPELINE / "tests" / "fixtures")
    else:
        inputs = read_live(region, args.out / "raw")
    if not inputs.places:
        raise SystemExit("The source returned no places; keeping the previous catalogue")
    community = set(json.loads(args.community_ids.read_text())) if args.community_ids else set()
    previous = read_previous(args.previous, region)
    manifest = write_all(inputs, previous, community, region, args.out)
    report(manifest, args.out, region)
    return 0


if __name__ == "__main__":
    sys.exit(main())
