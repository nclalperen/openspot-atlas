"""Loads region settings, category maps and addresses."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from functools import cache
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
PIPELINE = ROOT / "pipeline"


@dataclass(frozen=True, slots=True)
class BBox:
    xmin: float
    ymin: float
    xmax: float
    ymax: float

    def contains(self, lat: float, lng: float) -> bool:
        return self.ymin <= lat <= self.ymax and self.xmin <= lng <= self.xmax

    def as_list(self) -> list[float]:
        return [self.xmin, self.ymin, self.xmax, self.ymax]


@dataclass(frozen=True, slots=True)
class Region:
    slug: str
    name: str
    timezone: str
    bbox: BBox
    launch_name: str
    launch_bbox: BBox
    default_radius_m: int
    radius_m: dict[str, int]
    confidence_new: float
    confidence_keep: float
    drop_after_missing_releases: int
    ibb_licence: str | None

    def radius_for(self, category: str) -> int:
        return self.radius_m.get(category, self.default_radius_m)


@cache
def _settings() -> dict:
    return yaml.safe_load((PIPELINE / "config" / "regions.yaml").read_text(encoding="utf-8"))


def load_region(slug: str) -> Region:
    regions = _settings()["regions"]
    if slug not in regions:
        raise SystemExit(f"Unknown region '{slug}'. Known: {', '.join(regions)}")
    r = regions[slug]
    return Region(
        slug=slug,
        name=r["name"],
        timezone=r["timezone"],
        bbox=BBox(**r["bbox"]),
        launch_name=r["launch_area"]["name"],
        launch_bbox=BBox(**r["launch_area"]["bbox"]),
        default_radius_m=r["default_radius_m"],
        radius_m=r["radius_m"],
        confidence_new=r["confidence"]["new"],
        confidence_keep=r["confidence"]["keep"],
        drop_after_missing_releases=r["drop_after_missing_releases"],
        ibb_licence=r["ibb_licence"],
    )


@dataclass(frozen=True, slots=True)
class Rule:
    """One way an Overture place can become one of our categories."""

    category: str
    types: frozenset[str]
    names: str
    not_names: str
    not_types: frozenset[str]

    def matches(self, place_type: str, folded_name: str) -> bool:
        if (self.types and place_type not in self.types) or place_type in self.not_types:
            return False
        return self.accepts_name(folded_name)

    def accepts_name(self, folded_name: str) -> bool:
        if self.names and not re.search(self.names, folded_name):
            return False
        return not (self.not_names and re.search(self.not_names, folded_name))


@cache
def overture_rules() -> tuple[Rule, ...]:
    return tuple(
        Rule(
            category=r["category"],
            types=frozenset(r.get("types", ())),
            names="|".join(r.get("names", ())),
            not_names="|".join(r.get("not_names", ())),
            not_types=frozenset(r.get("not_types", ())),
        )
        for r in _settings()["overture_rules"]
    )


def name_fits(category: str, folded_name: str) -> bool:
    """Whether a name supports a category, for sources that have already chosen one."""
    rules = [r for r in overture_rules() if r.category == category]
    return not rules or any(r.accepts_name(folded_name) for r in rules)


def osm_categories() -> dict[str, str]:
    return _settings()["osm_categories"]


@cache
def _shared(name: str) -> dict:
    return json.loads((ROOT / "shared" / name).read_text(encoding="utf-8"))


def source_url(name: str) -> str:
    return _shared("config/endpoints.json")["sources"][name]


def enums() -> dict:
    return _shared("contracts/enums.json")


def catalog_fields() -> dict:
    return _shared("contracts/catalog_fields.json")
