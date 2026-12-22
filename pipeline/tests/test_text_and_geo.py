import pytest
from src.geo import Grid, haversine_m
from src.text import clean_name, fold, has_phone_number, normalise_name


def test_normalise_matches_shared_vectors(vectors):
    for name, expected in vectors["normalise"]:
        assert normalise_name(name) == expected


def test_fold_matches_shared_vectors(vectors):
    for text, expected in vectors["fold"]:
        assert fold(text) == expected


def test_clean_name_removes_control_characters_only():
    assert clean_name("  Moda\u200b \n Çay  Evi ") == "Moda Çay Evi"


@pytest.mark.parametrize(
    ("name", "expected"),
    [("Kitap Alanlar 0532 000 00 00", True), ("212 İstanbul Outlet", False), ("Cafe 1453", False)],
)
def test_phone_numbers(name, expected):
    assert has_phone_number(name) is expected


def test_haversine_matches_shared_vector(vectors):
    v = vectors["haversine"]
    assert haversine_m(*v["a"], *v["b"]) == pytest.approx(v["metres"], abs=0.05)


def test_grid_finds_everything_in_reach_and_nothing_else():
    grid = Grid(40)
    points = [(40.98 + i * 0.0001, 29.05 + j * 0.0001) for i in range(-9, 10) for j in range(-9, 10)]
    for point in points:
        grid.add(*point, point)
    expected = {p for p in points if haversine_m(40.98, 29.05, *p) <= 40}
    assert {p for _, p in grid.near(40.98, 29.05)} == expected
    assert 0 < len(expected) < len(points)
