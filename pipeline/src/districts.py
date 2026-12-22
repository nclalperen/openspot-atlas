"""Finds the district of each venue. District shapes are ODbL."""

from __future__ import annotations

from collections.abc import Sequence

import shapely

from .fetch_overture import District
from .model import Venue

# About 300 m. Ferry piers and seafront cafes sit just outside the land outline.
COAST_TOLERANCE_DEG = 0.003


def assign(venues: Sequence[Venue], districts: Sequence[District]) -> list[int | None]:
    """Return the index of each venue's district, in order, or None outside all of them."""
    if not venues or not districts:
        return [None] * len(venues)
    tree = shapely.STRtree([shapely.from_wkb(d.wkb) for d in districts])
    points = shapely.points([(v.lng, v.lat) for v in venues])
    result: list[int | None] = [None] * len(venues)
    pairs = tree.query_nearest(points, max_distance=COAST_TOLERANCE_DEG, all_matches=False)
    for venue_index, district_index in pairs.T.tolist():
        result[venue_index] = district_index
    return result
