"""Reads Wi-Fi hints and extra venues from OpenStreetMap.

Everything here is ODbL and may only be written to the separate OSM file.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx

from .config import Region, name_fits, osm_categories, source_url
from .model import Venue
from .text import clean_name, fold, has_phone_number, normalise_name

USER_AGENT = "openspot-atlas-pipeline/0.1"

# What OSM actually records is the price of the Wi-Fi, not whether it has a login.
WIFI_BY_FEE = {"no": "free", "customers": "customers", "yes": "paid"}


@dataclass(slots=True)
class OsmPlace:
    venue: Venue
    wifi: str | None


def build_query(region: Region) -> str:
    b = region.bbox
    box = f"({b.ymin},{b.xmin},{b.ymax},{b.xmax})"
    return (
        "[out:json][timeout:90];("
        f'nwr["amenity"~"^(cafe|library|coworking_space)$"]["name"]{box};'
        f'nwr["internet_access"~"^(wlan|yes|wired)$"]["name"]{box};'
        ");out tags center;"
    )


def fetch(region: Region, cache_file: Path) -> dict[str, Any]:
    """One request per run, saved so that a repeat run does not ask again."""
    if cache_file.exists():
        return json.loads(cache_file.read_text(encoding="utf-8"))
    response = httpx.post(
        source_url("overpass"),
        data={"data": build_query(region)},
        headers={"User-Agent": USER_AGENT},
        timeout=120,
    )
    response.raise_for_status()
    data = response.json()
    if not data.get("elements"):
        raise ValueError("Overpass returned no places")
    cache_file.parent.mkdir(parents=True, exist_ok=True)
    cache_file.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return data


def wifi_value(tags: dict[str, str]) -> str | None:
    if tags.get("internet_access") not in {"wlan", "yes", "wired"}:
        return None
    return WIFI_BY_FEE.get(tags.get("internet_access:fee", ""), "available")


def category_of(tags: dict[str, str], folded_name: str) -> str | None:
    category = next(
        (c for tag, c in osm_categories().items() if tags.get(tag.split("=")[0]) == tag.split("=")[1]), None
    )
    return category if category and name_fits(category, folded_name) else None


def parse(data: dict[str, Any], region: Region) -> list[OsmPlace]:
    places = []
    for element in data["elements"]:
        tags = element.get("tags", {})
        point = element if "lat" in element else element.get("center", {})
        name = clean_name(tags.get("name", ""))
        if "lat" not in point or not normalise_name(name) or has_phone_number(name):
            continue
        if not region.bbox.contains(point["lat"], point["lon"]):
            continue
        category = category_of(tags, fold(name))
        if category is None:
            continue
        venue = Venue(
            source_key=f"osm:{element['type']}/{element['id']}",
            name=name,
            lat=round(point["lat"], 5),
            lng=round(point["lon"], 5),
            category=category,
        )
        places.append(OsmPlace(venue, wifi_value(tags)))
    return places
