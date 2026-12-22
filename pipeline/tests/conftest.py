import json
from pathlib import Path

import pytest
from src.config import ROOT, load_region
from src.model import Venue

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture(scope="session")
def region():
    return load_region("istanbul")


@pytest.fixture(scope="session")
def vectors():
    return json.loads((ROOT / "shared/contracts/test_vectors.json").read_text(encoding="utf-8"))


@pytest.fixture
def make():
    """Build a venue `north_m` metres north of a fixed point."""

    def build(key: str, name: str, north_m: float = 0, category: str = "cafe", confidence: float = 0.9):
        return Venue(
            f"overture:{key}",
            name,
            40.98 + north_m / 111_195,
            29.05,
            category,
            confidence,
            {"meta": "CDLA-Permissive-2.0"},
        )

    return build
