"""Downloads the catalogue that is live now, so that IDs and missing venues carry over.

    python -m src.previous --region istanbul --site "$SITE" --out previous

A 404 for the manifest means nothing has been published yet. Any other problem stops the run:
carrying on without the old catalogue would silently drop venues that people have tested.
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

import httpx


def download(site: str, region: str, out: Path) -> bool:
    """Return False when nothing has been published yet."""
    base = site.rstrip("/") + "/data/"
    with httpx.Client(timeout=60, follow_redirects=True) as client:
        manifest = client.get(f"{base}{region}.manifest.v1.json")
        if manifest.status_code == 404:
            return False
        manifest.raise_for_status()
        files = {f"{region}.state.v1.json", manifest.json()["files"]["catalog"]["path"]}
        out.mkdir(parents=True, exist_ok=True)
        for name in sorted(files):
            (out / name).write_bytes(client.get(base + name).raise_for_status().content)
    return True


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Download the published catalogue.")
    parser.add_argument("--region", required=True)
    parser.add_argument("--site", required=True)
    parser.add_argument("--out", type=Path, default=Path("previous"))
    args = parser.parse_args(argv)
    found = download(args.site, args.region, args.out)
    print("Downloaded the published catalogue" if found else "Nothing published yet: this is the first run")
    return 0


if __name__ == "__main__":
    sys.exit(main())
