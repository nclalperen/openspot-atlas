"""Merges records that describe the same place."""

from __future__ import annotations

from collections.abc import Collection

from rapidfuzz.fuzz import token_sort_ratio

from .geo import Grid
from .model import Venue
from .text import normalise_name

REACH_M = 40.0
OTHER_SOURCE_REACH_M = 75.0
CLOSE_M = 20.0
# At 78 different cafes that share a district name were merged ("A&F Koşuyolu" with
# "BLAK Coffee Co. Koşuyolu"). On the December 2026 data every wrong pair scored 80 or less.
CLOSE_SIMILARITY = 82.0
FAR_SIMILARITY = 88.0

# A library is not merged into its university: dropping the generic word
# "kütüphanesi" makes their names equal, but they are different places to work.
_COMPATIBLE = {frozenset(p) for p in (("cafe", "bookstore"), ("cafe", "coworking"), ("library", "coworking"))}


def compatible(a: str, b: str) -> bool:
    return a == b or "other_public" in (a, b) or frozenset((a, b)) in _COMPATIBLE


def same_place(distance_m: float, name_a: str, name_b: str, category_a: str, category_b: str) -> bool:
    """Names must already be normalised."""
    if not compatible(category_a, category_b):
        return False
    needed = CLOSE_SIMILARITY if distance_m <= CLOSE_M else FAR_SIMILARITY
    return distance_m <= REACH_M and token_sort_ratio(name_a, name_b) >= needed


def same_place_across_sources(
    distance_m: float, name_a: str, name_b: str, category_a: str, category_b: str
) -> bool:
    """Looser than same_place(), for one record from each of two sources.

    Two sources often place the same cafe 50 m apart or add its district to the name. Within one
    source, two such records are more likely to be two places.
    """
    if same_place(distance_m, name_a, name_b, category_a, category_b):
        return True
    if not compatible(category_a, category_b):
        return False
    if name_a == name_b:
        return distance_m <= OTHER_SOURCE_REACH_M
    a, b = (name.removeprefix("ibb ").split() for name in (name_a, name_b))
    return distance_m <= REACH_M and a[:1] == b[:1] and (set(a) <= set(b) or set(b) <= set(a))


class PlaceIndex:
    """Looks up a known venue by name and position."""

    def __init__(self, venues: Collection[Venue] = ()) -> None:
        self._grid: Grid[tuple[Venue, str]] = Grid(OTHER_SOURCE_REACH_M)
        for venue in venues:
            self.add(venue)

    def add(self, venue: Venue) -> None:
        self._grid.add(venue.lat, venue.lng, (venue, normalise_name(venue.name)))

    def match(self, venue: Venue, other_source: bool = False) -> Venue | None:
        same = same_place_across_sources if other_source else same_place
        name = normalise_name(venue.name)
        hits = [
            (-token_sort_ratio(name, other_name), distance, other.id, other)
            for distance, (other, other_name) in self._grid.near(venue.lat, venue.lng)
            if same(distance, name, other_name, venue.category, other.category)
        ]
        return min(hits, key=lambda h: h[:3])[3] if hits else None

    def match_exact_name(self, venue: Venue) -> Venue | None:
        name = normalise_name(venue.name)
        hits = [
            (distance, other.id, other)
            for distance, (other, other_name) in self._grid.near(venue.lat, venue.lng)
            if other_name == name and distance <= REACH_M
        ]
        return min(hits, key=lambda h: h[:2])[2] if hits else None


def merge(venues: list[Venue], known_ids: Collection[str] = ()) -> tuple[list[Venue], dict[str, str]]:
    """Return the kept venues and a map from each merged ID to the ID it joined.

    A venue already in the published catalogue wins over a new one, so its ID
    and its tests survive. After that, higher confidence wins.
    """
    index, kept, merged = PlaceIndex(), [], {}
    for venue in sorted(venues, key=lambda v: (v.id not in known_ids, -v.confidence, v.id)):
        existing = index.match(venue)
        if existing is None:
            index.add(venue)
            kept.append(venue)
        else:
            merged[venue.id] = existing.id
            existing.datasets.update(venue.datasets)
    return kept, merged
