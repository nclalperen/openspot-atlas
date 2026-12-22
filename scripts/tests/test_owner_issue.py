"""Runs the issue script with a stand-in for the gh command."""

import os
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "owner_issue.sh"


@pytest.fixture
def run(tmp_path):
    log = tmp_path / "calls"

    def call(waiting: str, open_issue: str = ""):
        log.write_text("")
        gh = tmp_path / "gh"
        gh.write_text(
            '#!/bin/sh\nif [ "$1 $2" = "issue list" ]; then printf "%s" "$OPEN"; '
            'else echo "$1 $2 $3" >> "$LOG"; fi\n'
        )
        gh.chmod(0o755)
        env = {**os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}", "OPEN": open_issue, "LOG": str(log)}
        result = subprocess.run([SCRIPT, waiting], env=env, capture_output=True, text=True)
        return result.returncode, log.read_text().splitlines()

    return call


@pytest.mark.parametrize(
    ("waiting", "open_issue", "expected"),
    [
        ("0", "", []),
        ("2", "", ["label create owner-requests", "issue create --label"]),
        ("2", "7 Owner requests waiting: 2", []),
        ("3", "7 Owner requests waiting: 2", ["issue edit 7", "issue comment 7"]),
        ("1", "7 Owner requests waiting: 2", ["issue edit 7"]),
        ("0", "7 Owner requests waiting: 2", ["issue close 7"]),
    ],
)
def test_one_issue_follows_the_number(run, waiting, open_issue, expected):
    assert run(waiting, open_issue) == (0, expected)


@pytest.mark.parametrize("bad", ["", "abc", "-1", "$(id)"])
def test_refuses_anything_but_a_number(run, bad):
    code, calls = run(bad)
    assert code != 0
    assert calls == []
