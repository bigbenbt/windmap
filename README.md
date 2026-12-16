# Wind Map — backend

Java / Spring Boot backend for the **Wind Map** art project. It fetches wind
observations from the U.S. National Weather Service, caches them on a grid over
the contiguous United States, and serves them as JSON for a browser-based wind
map. (The visual front end — the land/ocean outline and the flowing particles —
is a later part; this is the data layer.)

## Requirements

- **JDK 21+** (built and tested on 27)
- **Maven 3.9+**

## Build & run

```sh
mvn package                 # compile + jar
mvn spring-boot:run         # run in place
#   — or —
java -jar target/windmap-0.1.0-SNAPSHOT.jar
```

The server comes up on **http://localhost:8080** in about two seconds. The wind
grid seeds *in the background* on startup (~105s at the default 2.5° spacing), so
the endpoint answers immediately and fills in as cells are fetched.

## API

### `GET /api/wind`

The whole cached field: a flat list of wind cells plus a grid descriptor.

```json
{
  "source": "NWS",
  "updatedAt": "2026-12-16T01:04:56Z",
  "grid": {
    "latMin": 24.5, "latMax": 49.5,
    "lonMin": -125.0, "lonMax": -67.0,
    "dLat": 2.5, "dLon": 2.5
  },
  "cells": [
    { "lat": 34.5, "lon": -115.0, "bearingDegrees": 0.0,
      "speedMph": 2.0, "fetchedAt": "2026-12-16T01:04:56Z" }
  ]
}
```

- `bearingDegrees` is **meteorological** — the direction the wind comes *from*.
  A renderer that shows flow adds 180° to get the direction particles travel.
- `cells` sit on a regular lat/lon lattice (`latMin + row·dLat`), so the front
  end can place and interpolate them from `grid` alone.

### Self-documenting API (OpenAPI + Swagger UI)

- **Swagger UI:** http://localhost:8080/swagger-ui/index.html
- **OpenAPI 3 spec:** http://localhost:8080/v3/api-docs

Both are generated from the controllers and records by
[springdoc-openapi](https://springdoc.org) — there is no separate spec file to
keep in sync.

## Configuration

Everything below lives in `src/main/resources/application.properties` — knobs,
not code:

| property | default | what it does |
|---|---|---|
| `windmap.grid.latMin` / `latMax` / `lonMin` / `lonMax` | CONUS box | the sampled bounding box |
| `windmap.grid.dLat` / `dLon` | `2.5` | spacing in degrees — smaller means more detail, more NWS calls, and a slower seed |
| `windmap.grid.delayMs` | `25` | politeness pause between NWS calls |
| `server.port` | `8080` | http port |

For a fast, low-volume demo run, override the spacing on the command line:

```sh
java -jar target/windmap-0.1.0-SNAPSHOT.jar --windmap.grid.dLat=10 --windmap.grid.dLon=10
```

## Data source

Wind data comes from the **U.S. National Weather Service** (`api.weather.gov`) —
public domain, no API key. Ocean and out-of-coverage grid points are skipped
(NWS answers them `InvalidPoint`). Attribution: *National Weather Service, NOAA.*

## Layout

```
com.example.windmap
├── WindmapApplication    root — entry point; scans the sub-packages
├── web/                  WindController       REST surface (GET /api/wind)
├── service/              WindService          orchestration only
├── nws/                  WindClient           NWS HTTP client
│                         NwsPointsResponse    NWS response DTOs
│                         NwsForecastResponse
├── mapper/               WindMapper           nws DTO → model boundary
├── model/                WindCell             domain + per-cell wire format
│                         WindResponse         API envelope
│                         WindGrid             grid descriptor
├── repository/           WindRepository       H2 cache
└── config/               OpenApiConfig        Swagger / OpenAPI metadata
```

## Notes

- The cache is **in-memory H2** — it resets on every restart, so the grid
  re-seeds each time you run.
- Seeding runs on a background thread; startup is never blocked by it.
