"""Turkish-aware name folding, shared by merging and matching."""

from __future__ import annotations

import re
import unicodedata

_TURKISH = str.maketrans("İIıŞşĞğÜüÖöÇç", "iiissgguuoocc")
_GENERIC = {"cafe", "kafe", "kahve", "coffee", "subesi", "kutuphanesi"}


def fold(text: str) -> str:
    """Lowercase, drop accents and punctuation, collapse spaces."""
    folded = unicodedata.normalize("NFKD", text.translate(_TURKISH)).lower()
    folded = "".join(c for c in folded if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^0-9a-z]+", " ", folded).split())


def normalise_name(name: str) -> str:
    """Fold a name and remove generic words, unless nothing would remain."""
    folded = fold(name)
    kept = [w for w in folded.split() if w not in _GENERIC]
    return " ".join(kept) or folded


def clean_name(name: str) -> str:
    """Tidy a display name without changing its spelling."""
    printable = "".join(c for c in name if unicodedata.category(c)[0] != "C")
    return " ".join(printable.split())


def has_phone_number(name: str) -> bool:
    """Adverts put a mobile number in the name. Those are personal data, not venues."""
    return len(re.sub(r"\D", "", name)) >= 10
