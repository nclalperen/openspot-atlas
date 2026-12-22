"""Data passed between pipeline steps."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field


def venue_id(source_key: str) -> str:
    """Stable ID from a source key such as 'overture:…' or 'osm:node/123'."""
    return "v_" + hashlib.sha256(source_key.encode()).hexdigest()[:12]


@dataclass(slots=True)
class Venue:
    source_key: str
    name: str
    lat: float
    lng: float
    category: str
    confidence: float = 1.0
    datasets: dict[str, str] = field(default_factory=dict)  # dataset name -> licence
    id: str = ""

    def __post_init__(self) -> None:
        self.id = self.id or venue_id(self.source_key)


@dataclass(slots=True)
class Skipped:
    """An optional layer that was not built, and why."""

    layer: str
    reason: str
