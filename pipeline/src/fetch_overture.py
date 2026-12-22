"""Reads places and district shapes from Overture Maps.

The public bucket keeps only the newest releases, so the release is looked up
on every run and never written down in settings.
"""

from __future__ import annotations

import json
import re
from collections.abc import Collection
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any

import httpx

from .config import BBox, Region, overture_rules, source_url
from .model import Venue, venue_id
from .text import clean_name, fold, has_phone_number, normalise_name

if TYPE_CHECKING:
    import duckdb

# text.fold() in SQL, to avoid downloading every place. Only a first pass: to_venues() decides.
FOLDED_NAME = """trim(regexp_replace(lower(strip_accents(replace(replace(
    names.primary, 'ı', 'i'), 'İ', 'i'))), '[^0-9a-z]+', ' ', 'g'))"""
CLOSED = {"permanently_closed", "temporarily_closed", "closed"}


@dataclass(slots=True)
class District:
    name: str
    wkb: bytes


def newest_release(listing_xml: str) -> str:
    found = re.findall(r"<Prefix>release/(\d{4}-\d{2}-\d{2})\.(\d+)/</Prefix>", listing_xml)
    if not found:
        raise RuntimeError("No Overture releases found in the bucket listing")
    date, minor = max(found, key=lambda r: (r[0], int(r[1])))
    return f"{date}.{minor}"


def fetch_newest_release() -> str:
    params = {"list-type": "2", "prefix": "release/", "delimiter": "/"}
    response = httpx.get(source_url("overtureListing"), params=params, timeout=30)
    response.raise_for_status()
    return newest_release(response.text)


def connect() -> duckdb.DuckDBPyConnection:
    """Open DuckDB for anonymous reads.

    Credentials in the environment are cleared on purpose: the bucket is public
    and rejects requests signed with keys it does not know.
    """
    import duckdb

    db = duckdb.connect()
    db.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial;")
    db.execute("SET s3_region='us-west-2'")
    for setting in ("s3_access_key_id", "s3_secret_access_key", "s3_session_token"):
        db.execute(f"SET {setting}=''")
    return db


def _overlaps(box: BBox) -> str:
    return (
        f"bbox.xmin <= {box.xmax} AND bbox.xmax >= {box.xmin} "
        f"AND bbox.ymin <= {box.ymax} AND bbox.ymax >= {box.ymin}"
    )


def fetch_place_rows(db: duckdb.DuckDBPyConnection, release: str, region: Region) -> list[dict[str, Any]]:
    path = f"{source_url('overtureBucket')}{release}/theme=places/type=place/*"
    rules = overture_rules()
    types = sorted({t for r in rules for t in r.types})
    names_only = "|".join(r.names for r in rules if not r.types)
    cursor = db.execute(
        f"""
        SELECT id, names.primary AS name, ST_Y(geometry) AS lat, ST_X(geometry) AS lng,
               taxonomy.primary AS taxonomy, confidence, operating_status,
               [{{'dataset': s.dataset, 'license': s.license}} FOR s IN sources] AS sources
        FROM read_parquet(?)
        WHERE {_overlaps(region.bbox)}
          AND confidence >= ?
          AND (list_contains(?, taxonomy.primary) OR regexp_matches({FOLDED_NAME}, ?))
        ORDER BY id
        """,
        [path, region.confidence_keep, types, names_only],
    )
    columns = [c[0] for c in cursor.description]
    return [dict(zip(columns, row, strict=True)) for row in cursor.fetchall()]


def fetch_districts(db: duckdb.DuckDBPyConnection, release: str, region: Region) -> list[District]:
    path = f"{source_url('overtureBucket')}{release}/theme=divisions/type=division_area/*"
    rows = db.execute(
        f"""
        SELECT names.primary, ST_AsWKB(geometry)
        FROM read_parquet(?)
        WHERE country = 'TR' AND subtype = 'county' AND class = 'land' AND {_overlaps(region.bbox)}
        ORDER BY names.primary
        """,
        [path],
    ).fetchall()
    return [District(name, bytes(wkb)) for name, wkb in rows]


def to_venues(rows: list[dict[str, Any]], region: Region) -> list[Venue]:
    """Turn raw rows into venues. Keeps everything above the lower confidence cutoff."""
    rules, venues = overture_rules(), []
    for row in rows:
        name = clean_name(row["name"] or "")
        if not normalise_name(name) or has_phone_number(name):
            continue
        if (row["operating_status"] or "") in CLOSED or not region.bbox.contains(row["lat"], row["lng"]):
            continue
        folded, place_type = fold(name), row["taxonomy"] or ""
        category = next((r.category for r in rules if r.matches(place_type, folded)), None)
        if category is None or row["confidence"] < region.confidence_keep:
            continue
        venues.append(
            Venue(
                source_key=f"overture:{row['id']}",
                name=name,
                lat=round(row["lat"], 5),
                lng=round(row["lng"], 5),
                category=category,
                confidence=row["confidence"],
                datasets={s["dataset"]: s["license"] or "unknown" for s in row["sources"]},
            )
        )
    return venues


def refused_ids(
    rows: list[dict[str, Any]], accepted: list[Venue], community_ids: Collection[str]
) -> set[str]:
    """Venues still in the source that must go now instead of being carried forward.

    Closed venues always go. Ones our category rules refuse go unless people have tested them.
    """
    closed = {venue_id(f"overture:{r['id']}") for r in rows if (r["operating_status"] or "") in CLOSED}
    present = {venue_id(f"overture:{r['id']}") for r in rows}
    return closed | (present - {v.id for v in accepted} - set(community_ids))


def load_offline(folder: Path) -> tuple[str, list[dict[str, Any]], list[District]]:
    import shapely

    data = json.loads((folder / "overture.json").read_text(encoding="utf-8"))
    districts = [District(d["name"], shapely.to_wkb(shapely.from_wkt(d["wkt"]))) for d in data["districts"]]
    return data["release"], data["places"], districts
