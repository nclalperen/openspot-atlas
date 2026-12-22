"""Distances and a small spatial index."""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Iterator
from typing import Generic, TypeVar

EARTH_RADIUS_M = 6_371_008.8
T = TypeVar("T")


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    a1, o1, a2, o2 = map(math.radians, (lat1, lng1, lat2, lng2))
    h = math.sin((a2 - a1) / 2) ** 2 + math.cos(a1) * math.cos(a2) * math.sin((o2 - o1) / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(h))


class Grid(Generic[T]):
    """Finds items near a point. Cells are at least `reach_m` wide, so 3x3 cells are enough."""

    def __init__(self, reach_m: float, max_lat: float = 60.0) -> None:
        self.reach_m = reach_m
        self._dlat = reach_m / 110_000
        self._dlng = reach_m / (110_000 * math.cos(math.radians(max_lat)))
        self._cells: dict[tuple[int, int], list[tuple[float, float, T]]] = defaultdict(list)

    def _cell(self, lat: float, lng: float) -> tuple[int, int]:
        return math.floor(lat / self._dlat), math.floor(lng / self._dlng)

    def add(self, lat: float, lng: float, item: T) -> None:
        self._cells[self._cell(lat, lng)].append((lat, lng, item))

    def near(self, lat: float, lng: float) -> Iterator[tuple[float, T]]:
        """Yield (distance, item) for everything within reach."""
        y, x = self._cell(lat, lng)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                for ilat, ilng, item in self._cells.get((y + dy, x + dx), ()):
                    distance = haversine_m(lat, lng, ilat, ilng)
                    if distance <= self.reach_m:
                        yield distance, item
