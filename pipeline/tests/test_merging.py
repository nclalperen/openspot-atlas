from dataclasses import replace

import pytest
from src.carry_forward import Missing, State, above_cutoff, carry_forward
from src.dedupe import PlaceIndex, merge
from src.model import venue_id


def names(venues):
    return sorted(v.name for v in venues)


@pytest.mark.parametrize(
    ("a", "b", "metres", "merged"),
    [
        ("Deneme Kafe", "DENEME CAFE", 5, True),
        ("Hook Cafe ve Bistro", "Hook Cafe & Bistro", 34, True),
        ("Adriano Antique Cafe", "Adriano Antik Kafe", 5, True),
        ("Adriano Antique Cafe", "Adriano Antik Kafe", 30, False),
        ("Kahve Dünyası", "Kahve Dünyası", 100, False),
        ("A&F Koşuyolu", "BLAK Coffee Co. Koşuyolu", 4, False),
        ("The Co. Coffee Akaretler", "Simple Co Akaretler", 3, False),
        ("Hookah Lounge Halkalı", "Chiko Hookah Lounge", 0, False),
    ],
)
def test_merge_pairs(make, a, b, metres, merged):
    kept, _ = merge([make("a", a), make("b", b, metres)])
    assert len(kept) == (1 if merged else 2)


@pytest.mark.parametrize(
    ("a", "b", "metres", "same"),
    [
        ("Starbucks", "Starbucks", 70, True),
        ("Starbucks", "Starbucks", 100, False),
        ("Espressolab", "Espressolab Bebek", 22, True),
        ("Espressolab", "Espressolab Bebek", 60, False),
        ("Kronotrop Caddebostan", "Nou Caddebostan", 11, False),
        ("Moda Kafe", "Kronotrop Moda", 5, False),
        ("Hasan'ın Yeri", "Ersin'in Yeri", 21, False),
    ],
)
def test_matching_between_two_sources_is_looser(make, a, b, metres, same):
    index = PlaceIndex([make("a", a)])
    assert bool(index.match(make("b", b, metres), other_source=True)) is same


def test_municipal_library_matches_with_and_without_its_prefix(make):
    index = PlaceIndex([make("a", "Gülten Akın Kütüphanesi", category="library")])
    other = make("b", "İBB Gülten Akın Kütüphanesi", 28, "library")
    assert index.match(other, other_source=True)


def test_library_is_not_merged_into_its_university(make):
    pair = [make("a", "Örnek", category="university"), make("b", "Örnek Kütüphanesi", 5, "library")]
    assert len(merge(pair)[0]) == 2


def test_published_id_survives_a_merge(make):
    old, new = make("old", "Deneme Kafe", confidence=0.6), make("new", "Deneme Kafe", 5, confidence=0.99)
    kept, merged = merge([old, new], known_ids={old.id})
    assert [v.id for v in kept] == [old.id]
    assert merged == {new.id: old.id}


def test_merge_ignores_input_order(make):
    venues = [make(str(i), f"Kafe {i % 7}", i * 9) for i in range(40)]
    assert merge(venues) == merge(venues[::-1])


def test_ids_never_change():
    # Changing this value would detach every published test from its venue.
    assert venue_id("overture:abc") == "v_a5f32ae0ebeb"


def test_confidence_cutoffs_differ_for_known_venues(make, region):
    venue = make("a", "Sınırda Kafe", confidence=0.5)
    assert above_cutoff([venue], set(), region) == []
    assert above_cutoff([venue], {venue.id}, region) == [venue]


class TestCarryForward:
    @pytest.fixture
    def run(self, region):
        def step(current, previous, state=None, community=(), release="r1", merged=None, refused=()):
            return carry_forward(
                current, previous, state or State(), merged or {}, community, refused, release, region
            )

        return step

    def test_new_id_with_same_name_nearby_becomes_an_alias(self, make, run):
        old, new = make("old", "Deneme Kafe"), make("new", "Deneme Cafe", 30)
        venues, state = run([new], [old])
        assert venues == [new]
        assert state.aliases == {old.id: new.id}

    def test_same_name_further_away_is_not_an_alias(self, make, run):
        old, new = make("old", "Deneme Kafe"), make("new", "Deneme Kafe", 100)
        venues, state = run([new], [old])
        assert len(venues) == 2
        assert state.aliases == {}

    def test_aliases_are_followed_to_the_end(self, make, run):
        b, c = make("b", "Deneme Kafe"), make("c", "Deneme Kafe", 10)
        _, state = run([c], [b], State(aliases={"v_a": b.id}))
        assert state.aliases == {"v_a": c.id, b.id: c.id}

    def test_venue_without_tests_is_dropped_after_three_releases(self, make, run):
        venue, state, seen = make("a", "Kayıp Kafe"), State(), []
        venues = [venue]
        for release in ("r1", "r1", "r2", "r2", "r3"):
            venues, state = run([], venues, state, release=release)
            seen.append(len(venues))
        assert seen == [1, 1, 1, 1, 0]
        assert state == State()

    def test_venue_with_tests_is_kept(self, make, run):
        venue, state = make("a", "Kayıp Kafe"), State()
        venues = [venue]
        for release in ("r1", "r2", "r3", "r4", "r5"):
            venues, state = run([], venues, state, community={venue.id}, release=release)
        assert venues == [venue]
        assert state.missing == {venue.id: Missing(since="r1", last="r5", releases=5)}

    def test_returning_venue_is_no_longer_missing(self, make, run):
        venue = make("a", "Kayıp Kafe")
        _, state = run([], [venue])
        _, state = run([replace(venue)], [venue], state, release="r2")
        assert state.missing == {}

    def test_refused_venue_goes_at_once(self, make, run):
        venue = make("a", "Kapanmış Kafe")
        assert run([], [venue], community={venue.id}, refused={venue.id})[0] == []
