# Data licences

The code is AGPL-3.0-or-later (see `LICENSE`). The data has its own licences. Each published file holds data under one group of licences only, and the browser joins the files by venue ID.

| Published file | Content | Licence |
|---|---|---|
| `istanbul.catalog.v1.json` | Venue names, positions and categories from Overture Maps | CDLA-Permissive-2.0, Apache-2.0 and CC0-1.0, by source (below) |
| `istanbul.osm.v1.json` | Districts, Wi-Fi hints and venues that only OpenStreetMap has | ODbL-1.0 |
| `istanbul.state.v1.json` | Replaced IDs and venues missing from the source. The app does not load it. | Same as the catalogue |

## Sources in the catalogue

Every venue records which of these it came from.

| Source | Licence | Notice |
|---|---|---|
| Meta, Microsoft, Uberall, Overture | [CDLA-Permissive-2.0](https://cdla.dev/permissive-2-0/) | Overture Maps Foundation, overturemaps.org |
| Foursquare | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) | Copyright Foursquare Labs, Inc. Changed: filtered, categorised and merged with other sources. |
| AllThePlaces | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) | None required |

The build stops if a record with any other licence reaches the catalogue.

## OpenStreetMap

© OpenStreetMap contributors, available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). District outlines come from the same data, by way of Overture Maps. If you publish a database made from `istanbul.osm.v1.json`, it must carry the same licence.

## Map background

[OpenFreeMap](https://openfreemap.org/), © [OpenMapTiles](https://openmaptiles.org/), data from [OpenStreetMap](https://www.openstreetmap.org/copyright). This credit always stays visible on the map.

## Not published yet

Municipal Wi-Fi locations from İstanbul Büyükşehir Belediyesi are built but held back until their licence has been read and entered in `pipeline/config/regions.yaml`.

## Software shipped with the site

MapLibre GL JS (BSD-3-Clause), React (MIT), Lucide icons (ISC), Instrument Sans (OFL-1.1).
