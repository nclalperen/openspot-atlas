import json

import httpx
import pytest
from src import fetch_ibb, fetch_osm, fetch_overture
from src.config import overture_rules
from src.model import venue_id

from conftest import FIXTURES


def test_newest_release_compares_dates_then_versions():
    listing = "".join(
        f"<Prefix>release/{r}/</Prefix>"
        for r in ("2026-11-18.0", "2026-12-16.0", "2026-12-16.10", "2026-12-16.2")
    )
    assert fetch_overture.newest_release(listing) == "2026-12-16.10"
    with pytest.raises(RuntimeError):
        fetch_overture.newest_release("<ListBucketResult/>")


@pytest.mark.parametrize(
    ("name", "place_type", "expected"),
    [
        ("kahve dunyasi", "coffee_shop", "cafe"),
        ("easywork kadikoy", "cafe", "coworking"),
        ("ofisx co working", "professional_service", "coworking"),
        ("regus kartal", "rental_service", "coworking"),
        ("simsek sigorta aracilik", "coworking_space", None),
        ("pudo ofisim istanbul", "package_locker", None),
        ("marmara universitesi", "college_university", "university"),
        ("marmara universitesi hukuk fakultesi kutuphanesi", "college_university", "library"),
        ("bahcesehir college campus mimaroba", "college_university", None),
        ("aci okullari kemerburgaz kampusu", "college_university", None),
        ("ozel avrupa surucu kursu", "college_university", None),
        ("ikea", "furniture_store", "ikea"),
        ("ikea mobilya montaj", "furniture_store", None),
        ("cevahir avm", "shopping_mall", "mall"),
        ("spot esya", "shopping_mall", None),
        ("akbank", "bank", None),
    ],
)
def test_category_rules(name, place_type, expected):
    assert next((r.category for r in overture_rules() if r.matches(place_type, name)), None) == expected


def test_overture_rows_are_filtered(region):
    _, rows, _ = fetch_overture.load_offline(FIXTURES)
    keys = {v.source_key for v in fetch_overture.to_venues(rows, region) if ":fixture-" in v.source_key}
    kept = {"chain-a", "chain-b", "dup-a", "dup-b", "low", "cowork", "ikea", "uskudar"}
    assert keys == {f"overture:fixture-{k}" for k in kept}


def test_refused_ids(region):
    _, rows, _ = fetch_overture.load_offline(FIXTURES)
    accepted = fetch_overture.to_venues(rows, region)
    closed, school = venue_id("overture:fixture-closed"), venue_id("overture:fixture-school")
    assert {closed, school} <= fetch_overture.refused_ids(rows, accepted, set())
    tested = fetch_overture.refused_ids(rows, accepted, {closed, school})
    assert closed in tested
    assert school not in tested


def test_osm_places(region):
    data = json.loads((FIXTURES / "overpass.json").read_text(encoding="utf-8"))
    places = {p.venue.source_key: p for p in fetch_osm.parse(data, region)}
    assert {k: (p.venue.category, p.wifi) for k, p in places.items()} == {
        "osm:node/1": ("cafe", "customers"),
        "osm:way/2": ("cafe", "free"),
        "osm:node/3": ("other_public", "available"),
        "osm:node/6": ("cafe", None),
        "osm:node/10": ("library", "available"),
        "osm:node/11": ("cafe", None),
    }


@pytest.mark.parametrize(
    ("tags", "name", "expected"),
    [
        ({"amenity": "school"}, "ornek ilkokulu", None),
        ({"amenity": "kindergarten"}, "ornek anaokulu", None),
        ({"amenity": "clinic"}, "ornek klinik", None),
        ({"amenity": "bank"}, "ornek bank", None),
        ({"office": "company"}, "ornek holding", None),
        ({"building": "residential"}, "ornek residence", None),
        ({"amenity": "library"}, "ornek yayinevi", None),
        ({"amenity": "university"}, "ornek college", None),
        ({"amenity": "restaurant"}, "ornek lokanta", "other_public"),
        ({"shop": "books", "amenity": "cafe"}, "ornek kitap kafe", "cafe"),
        ({"tourism": "museum"}, "ornek muzesi", "other_public"),
    ],
)
def test_osm_accepts_only_places_open_to_visitors(tags, name, expected):
    assert fetch_osm.category_of({**tags, "internet_access": "wlan"}, name) == expected


def test_osm_request_is_cached_and_names_no_one(region, tmp_path, monkeypatch):
    calls = []

    def post(url, **kwargs):
        calls.append(kwargs)
        return httpx.Response(200, json={"elements": [{"type": "node"}]}, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", post)
    for _ in range(2):
        fetch_osm.fetch(region, tmp_path / "cache.json")
    assert len(calls) == 1
    assert "@" not in calls[0]["headers"]["User-Agent"]


def test_ibb_csv(region):
    venues = fetch_ibb.parse(fetch_ibb.read_rows((FIXTURES / "ibb_wifi.csv").read_bytes(), "csv"), region)
    assert [(v.name, v.lat, v.lng) for v in venues] == [
        ("Örnek Meydanı", 40.9905, 29.029),
        ("Örnek Parkı", 40.98, 29.06),
    ]


def test_ibb_reads_other_encodings_and_formats(region):
    windows = "Lokasyon Adı,Enlem,Boylam\nŞişli Meydanı,41.06,28.99\n".encode("cp1254")
    assert fetch_ibb.parse(fetch_ibb.read_rows(windows, "CSV"), region)[0].name == "Şişli Meydanı"
    feature = {"properties": {"ADI": "Park"}, "geometry": {"type": "Point", "coordinates": [29.0, 41.0]}}
    collection = json.dumps({"type": "FeatureCollection", "features": [feature]}).encode()
    assert fetch_ibb.parse(fetch_ibb.read_rows(collection, "geojson"), region)[0].lat == 41.0


def test_ibb_rejects_a_file_without_positions(region):
    with pytest.raises(ValueError, match="no position"):
        fetch_ibb.parse([{"Yıl": 2024, "Kullanıcı": 5}], region)


@pytest.mark.network
def test_live_bucket_is_readable_with_invalid_credentials(monkeypatch, region):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "invalid")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "invalid")
    monkeypatch.setenv("AWS_SESSION_TOKEN", "invalid")
    release = fetch_overture.fetch_newest_release()
    districts = fetch_overture.fetch_districts(fetch_overture.connect(), release, region)
    assert "Kadıköy" in {d.name for d in districts}
