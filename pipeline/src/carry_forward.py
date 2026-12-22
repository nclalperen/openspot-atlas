"""Keeps venue IDs and community data stable between monthly releases.

About 6% of venues vanish from the source each month and almost none return
under a new ID. Dropping them at once would throw away their speed tests.
"""

from __future__ import annotations

from collections.abc import Collection
from dataclasses import dataclass, field

from .config import Region
from .dedupe import PlaceIndex
from .model import Venue


@dataclass(slots=True)
class Missing:
    since: str  # first release without the venue
    last: str  # latest release counted
    releases: int


@dataclass(slots=True)
class State:
    """Remembered between runs. Published next to the catalogue but not loaded by the app."""

    aliases: dict[str, str] = field(default_factory=dict)
    missing: dict[str, Missing] = field(default_factory=dict)


def above_cutoff(venues: list[Venue], known_ids: Collection[str], region: Region) -> list[Venue]:
    """New venues need the higher confidence; known ones stay until the lower one."""
    return [
        v
        for v in venues
        if v.confidence >= (region.confidence_keep if v.id in known_ids else region.confidence_new)
    ]


def _follow(aliases: dict[str, str], start: str) -> str:
    seen, current = {start}, start
    while current in aliases and aliases[current] not in seen:
        current = aliases[current]
        seen.add(current)
    return current


def carry_forward(
    current: list[Venue],
    previous: list[Venue],
    state: State,
    merged: dict[str, str],
    community_ids: Collection[str],
    refused: Collection[str],
    release: str,
    region: Region,
) -> tuple[list[Venue], State]:
    index = PlaceIndex(current)
    present = {v.id for v in current}
    result = list(current)
    aliases, missing = dict(state.aliases), {}

    for venue in previous:
        if venue.id in present or venue.id in refused:
            continue
        if venue.id in merged:
            aliases[venue.id] = merged[venue.id]
            continue
        if replacement := index.match_exact_name(venue):
            aliases[venue.id] = replacement.id
            continue

        record = state.missing.get(venue.id) or Missing(since=release, last="", releases=0)
        if record.last != release:
            record = Missing(record.since, release, record.releases + 1)
        if venue.id in community_ids or record.releases < region.drop_after_missing_releases:
            result.append(venue)
            missing[venue.id] = record

    kept = {v.id for v in result}
    flat = {old: _follow(aliases, old) for old in aliases if old not in kept}
    return result, State({old: new for old, new in sorted(flat.items()) if new in kept}, missing)
