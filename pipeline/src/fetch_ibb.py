"""Reads municipal Wi-Fi locations from the İBB open data portal or a manual download."""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path
from typing import Any

import httpx

from .config import Region, source_url
from .model import Venue
from .text import clean_name, fold

_LAT = {"enlem", "latitude", "lat", "y"}
_LNG = {"boylam", "longitude", "lon", "lng", "long", "x"}
_NAME = ("lokasyon adi", "lokasyon", "adi", "ad", "name", "location")
_FORMATS = ("csv", "geojson", "json", "xlsx")


def _number(value: Any) -> float | None:
    try:
        return float(str(value).strip().replace(",", "."))
    except ValueError:
        return None


def _read_csv(raw: bytes) -> list[dict[str, Any]]:
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1254")
    header = text.split("\n", 1)[0]
    delimiter = max(",;\t", key=header.count)
    return list(csv.DictReader(io.StringIO(text), delimiter=delimiter))


def _read_json(raw: bytes) -> list[dict[str, Any]]:
    data = json.loads(raw)
    if isinstance(data, dict) and data.get("type") == "FeatureCollection":
        return [
            {
                **f["properties"],
                "lng": f["geometry"]["coordinates"][0],
                "lat": f["geometry"]["coordinates"][1],
            }
            for f in data["features"]
            if f.get("geometry", {}).get("type") == "Point"
        ]
    if isinstance(data, dict):
        data = data.get("records") or data.get("result", {}).get("records") or []
    return [r for r in data if isinstance(r, dict)]


def _read_xlsx(raw: bytes) -> list[dict[str, Any]]:
    from openpyxl import load_workbook

    rows = load_workbook(io.BytesIO(raw), read_only=True, data_only=True).active.iter_rows(values_only=True)
    header = [str(h or "") for h in next(rows, ())]
    return [dict(zip(header, row, strict=False)) for row in rows]


def read_rows(raw: bytes, file_format: str) -> list[dict[str, Any]]:
    file_format = file_format.lower().lstrip(".")
    if file_format == "csv":
        return _read_csv(raw)
    if file_format == "xlsx":
        return _read_xlsx(raw)
    return _read_json(raw)


def parse(rows: list[dict[str, Any]], region: Region) -> list[Venue]:
    """Raises ValueError when the rows have no usable position or name columns."""
    if not rows:
        raise ValueError("the file has no rows")
    columns = {fold(str(c)): c for c in rows[0] if c is not None}
    lat = next((columns[c] for c in columns if c in _LAT), None)
    lng = next((columns[c] for c in columns if c in _LNG), None)
    name = next((columns[c] for c in _NAME if c in columns), None)
    if lat is None or lng is None or name is None:
        raise ValueError(f"no position and name columns among: {', '.join(columns)}")

    venues: dict[str, Venue] = {}
    for row in rows:
        y, x = _number(row.get(lat)), _number(row.get(lng))
        label = clean_name(str(row.get(name) or ""))
        if y is None or x is None or not label or not region.bbox.contains(y, x):
            continue
        y, x = round(y, 5), round(x, 5)
        venue = Venue(f"ibb:{fold(label)}@{y},{x}", label, y, x, "municipal_wifi")
        venues[venue.id] = venue
    if not venues:
        raise ValueError("no rows fall inside the region")
    return list(venues.values())


def _from_portal(region: Region) -> list[Venue]:
    response = httpx.get(source_url("ibbCkan"), params={"q": "wifi", "rows": 50}, timeout=30)
    response.raise_for_status()
    problems = []
    for package in response.json()["result"]["results"]:
        resources = sorted(
            package.get("resources", []), key=lambda r: r.get("last_modified") or "", reverse=True
        )
        for resource in resources:
            file_format = (resource.get("format") or "").lower()
            if file_format not in _FORMATS:
                continue
            try:
                raw = httpx.get(resource["url"], timeout=60, follow_redirects=True).raise_for_status().content
                return parse(read_rows(raw, file_format), region)
            except (ValueError, KeyError, httpx.HTTPError) as error:
                problems.append(f"{resource.get('name')}: {error}")
    raise ValueError(f"no usable dataset on the portal ({'; '.join(problems[:3]) or 'none listed'})")


def fetch(region: Region, input_folder: Path) -> list[Venue]:
    """A manual download wins over the portal, because someone chose it."""
    for file_format in _FORMATS:
        file = input_folder / f"ibb_wifi.{file_format}"
        if file.exists():
            return parse(read_rows(file.read_bytes(), file_format), region)
    return _from_portal(region)
