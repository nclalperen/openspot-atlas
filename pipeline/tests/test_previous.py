import httpx
import pytest
from src.previous import download

MANIFEST = {"files": {"catalog": {"path": "istanbul.catalog.v1.json"}}}


@pytest.fixture
def site(monkeypatch):
    def serve(files):
        def handle(request):
            name = request.url.path.rsplit("/", 1)[-1]
            status, body = files.get(name, (404, None))
            return httpx.Response(status, json=body)

        real = httpx.Client
        monkeypatch.setattr(httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(handle), **kw))

    return serve


def test_downloads_catalogue_and_state(site, tmp_path):
    site(
        {
            "istanbul.manifest.v1.json": (200, MANIFEST),
            "istanbul.catalog.v1.json": (200, {"venues": []}),
            "istanbul.state.v1.json": (200, {"aliases": {}, "missing": {}}),
        }
    )
    assert download("https://example.org/atlas/", "istanbul", tmp_path)
    assert sorted(f.name for f in tmp_path.iterdir()) == [
        "istanbul.catalog.v1.json",
        "istanbul.state.v1.json",
    ]


def test_first_run(site, tmp_path):
    site({})
    assert download("https://example.org", "istanbul", tmp_path) is False


@pytest.mark.parametrize(
    "files",
    [
        {"istanbul.manifest.v1.json": (503, None)},
        {"istanbul.manifest.v1.json": (200, MANIFEST), "istanbul.catalog.v1.json": (404, None)},
    ],
)
def test_any_other_problem_stops_the_run(site, tmp_path, files):
    site(files)
    with pytest.raises(httpx.HTTPStatusError):
        download("https://example.org", "istanbul", tmp_path)
