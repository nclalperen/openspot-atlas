import json
import shutil
import sqlite3

import httpx
import pytest
from src import export
from src.config import ROOT, enums
from src.model import Venue, venue_id

from conftest import FIXTURES

SCHEMA = (ROOT / "worker-api" / "migrations" / "0001_init.sql").read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    out = tmp_path_factory.mktemp("dist")
    assert export.main(["--region", "istanbul", "--offline", "--out", str(out)]) == 0
    return out


def read(folder, layer):
    return json.loads((folder / f"istanbul.{layer}.v1.json").read_text(encoding="utf-8"))


def fixture_id(key):
    return venue_id(f"overture:fixture-{key}")


def test_catalogue_content(built):
    catalog = read(built, "catalog")
    ids = [v[0] for v in catalog["venues"]]
    assert len(ids) == len(set(ids)) > 100
    assert {fixture_id("chain-a"), fixture_id("chain-b"), fixture_id("dup-a")} <= set(ids)
    assert not {fixture_id(k) for k in ("dup-b", "low", "closed", "phone", "office", "school")} & set(ids)
    assert "ODbL" not in catalog["licence"]
    assert sum(d["venues"] for d in catalog["datasets"]) >= len(ids)


def test_same_input_gives_the_same_files(built, tmp_path):
    export.main(["--region", "istanbul", "--offline", "--out", str(tmp_path)])
    for file in built.rglob("*.*"):
        assert (tmp_path / file.relative_to(built)).read_bytes() == file.read_bytes(), file.name


def test_osm_file(built):
    catalog, osm = read(built, "catalog"), read(built, "osm")
    assert osm["licence"] == "ODbL-1.0"
    assert osm["catalog_id"] == catalog["catalog_id"]
    assert len(osm["district_of"]) == len(catalog["venues"])
    district = {
        venue[0]: osm["districts"][osm["district_codes"].index(code)]
        for venue, code in zip(catalog["venues"], osm["district_of"], strict=True)
        if code != "."
    }
    assert district[fixture_id("chain-a")] == "Kadıköy"
    assert district[fixture_id("uskudar")] == "Üsküdar"
    assert osm["wifi"] == {fixture_id("chain-a"): "customers"}
    assert {v[1]: v[5] for v in osm["venues"]} == {
        "Yalnız Haritada Kafe": "free",
        "Örnek Otel": "available",
        "Ağsız Kafe": None,
        "Örnek Halk Kütüphanesi": "available",
    }


def test_ibb_layer_is_not_published_without_a_licence(built):
    manifest = read(built, "manifest")
    assert "ibb" not in manifest["files"]
    assert "licence not confirmed" in manifest["skipped"][0]["reason"]
    assert not (built / "istanbul.ibb.v1.json").exists()
    assert (built / "unpublished" / "istanbul.ibb.v1.json").exists()


@pytest.mark.parametrize("licence", ["ODbL-1.0", "unknown", "CC-BY-NC-4.0"])
def test_build_stops_on_a_licence_that_is_not_allowed(licence, region):
    venue = Venue("overture:x", "Kafe", 41.0, 29.0, "cafe", datasets={"OpenStreetMap": licence})
    with pytest.raises(export.LicenceError, match=licence):
        export.build_catalog([venue], export.State(), export.Inputs("r1", "2026-01-01", [], []), region)


def test_build_stops_on_an_extra_field(built):
    catalog = read(built, "catalog")
    with pytest.raises(export.LicenceError, match="district_of"):
        export.check_catalog({**catalog, "district_of": "0"})
    with pytest.raises(export.LicenceError, match="extra or missing"):
        export.check_catalog({**catalog, "venues": [[*catalog["venues"][0], "free"]]})


def test_previous_catalogue_round_trip(built, region):
    previous = export.read_previous(built, region)
    catalog = read(built, "catalog")
    again = export.build_catalog(
        previous.venues, previous.state, export.Inputs("2026-12-16.0", "2026-01-01", [], []), region
    )
    assert again == catalog


def run_again(built, tmp_path, *extra):
    out = tmp_path / "next"
    arguments = ["--region", "istanbul", "--offline", "--previous", str(built), "--out", str(out), *extra]
    export.main(arguments)
    return out


def test_community_data_keeps_a_missing_venue(built, tmp_path):
    previous = tmp_path / "previous"
    shutil.copytree(built, previous)
    catalog = read(previous, "catalog")
    gone = venue_id("overture:gone")
    catalog["venues"].append([gone, "Kayıp Kafe", 40.97, 29.04, 0, 1])
    (previous / "istanbul.catalog.v1.json").write_text(json.dumps(catalog))
    ids = tmp_path / "ids.json"
    ids.write_text(json.dumps([gone]))

    result = read(run_again(previous, tmp_path, "--community-ids", str(ids)), "catalog")
    assert result["missing_since"] == {gone: "2026-12-16.0"}
    assert gone in {v[0] for v in result["venues"]}


def test_a_sudden_drop_stops_the_build(built, tmp_path):
    previous = tmp_path / "previous"
    shutil.copytree(built, previous)
    catalog, state = read(previous, "catalog"), read(previous, "state")
    for i in range(200):
        venue = venue_id(f"overture:gone-{i}")
        catalog["venues"].append([venue, f"Kayıp {i}", 41.2, 28.6 + i / 1000, 0, 1])
        state["missing"][venue] = {"since": "r1", "last": "r2", "releases": 2}
    (previous / "istanbul.catalog.v1.json").write_text(json.dumps(catalog))
    (previous / "istanbul.state.v1.json").write_text(json.dumps(state))
    with pytest.raises(SystemExit, match="down from"):
        run_again(previous, tmp_path)


def test_seeding_twice_changes_nothing(built):
    db = sqlite3.connect(":memory:")
    db.executescript(SCHEMA)
    sql = (built / "unpublished" / "seed_01.sql").read_text(encoding="utf-8")
    db.executescript(sql)
    first = db.total_changes
    expected = len(read(built, "catalog")["venues"]) + len(read(built, "osm")["venues"])
    assert first == expected
    db.executescript(sql)
    assert db.total_changes == first
    radius = db.execute("SELECT radius_m FROM venues WHERE id = ?", [fixture_id("ikea")]).fetchone()[0]
    assert radius == 120


def test_measured_size_limit_is_enforced(monkeypatch, tmp_path):
    monkeypatch.setattr(export, "CATALOG_LIMIT_KB", 1)
    with pytest.raises(SystemExit, match="limit is 1 KB"):
        export.main(["--region", "istanbul", "--offline", "--out", str(tmp_path)])


def test_contracts_agree_with_the_specification():
    text = (ROOT / "SPEC.md").read_text(encoding="utf-8")
    for category in enums()["category"]:
        assert category in text, f"{category} is missing from SPEC.md"


def test_live_run_survives_unreachable_optional_sources(monkeypatch, tmp_path, region):
    def refuse(*_args, **_kwargs):
        raise httpx.ConnectError("connection refused")

    release, places, districts = export.fetch_overture.load_offline(FIXTURES)
    monkeypatch.setattr(export.fetch_overture, "fetch_newest_release", lambda: release)
    monkeypatch.setattr(export.fetch_overture, "connect", lambda: None)
    monkeypatch.setattr(export.fetch_overture, "fetch_place_rows", lambda *_: places)
    monkeypatch.setattr(export.fetch_overture, "fetch_districts", lambda *_: districts)
    monkeypatch.setattr(httpx, "post", refuse)
    monkeypatch.setattr(httpx, "get", refuse)

    inputs = export.read_live(region, tmp_path)
    assert [s.layer for s in inputs.skipped] == ["osm_places", "ibb"]
    assert inputs.osm == []

    shutil.copy(FIXTURES / "overpass.json", tmp_path / "overpass-2026-01-01.json")
    inputs = export.read_live(region, tmp_path)
    assert len(inputs.osm) == 6
    assert "saved copy" in inputs.skipped[0].reason


def test_a_removal_follows_a_venue_to_its_new_id():
    seed = "\n".join(export.alias_statements(export.State(aliases={"v_old": "v_new", "v_older": "v_new"})))
    with sqlite3.connect(":memory:") as db:
        db.executescript(SCHEMA)
        db.execute("INSERT INTO venue_overrides VALUES ('v_old', 'delisted', NULL, '2026-12-22')")
        db.execute("INSERT INTO venue_overrides VALUES ('v_other', 'closed', NULL, '2026-12-22')")
        db.executescript(seed)
        assert db.execute("SELECT venue_id, status FROM venue_overrides ORDER BY 1").fetchall() == [
            ("v_new", "delisted"),
            ("v_other", "closed"),
        ]
        before = db.total_changes
        db.executescript(seed)
        assert db.total_changes == before


def test_no_replaced_ids_means_no_statements():
    assert export.alias_statements(export.State()) == []


def test_every_seed_statement_fits_the_database_limit(region):
    venues = [
        Venue(source_key="", id=f"v_{i:012x}", name="A", lat=40.98765, lng=29.01234, category="cafe")
        for i in range(1200)
    ]
    statements = export.seed_statements(venues, region)
    assert len(statements) == 3
    assert max(len(s.encode()) for s in statements) < 100_000
