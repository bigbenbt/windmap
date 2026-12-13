package com.example.windmap;

import java.time.Instant;

/**
 * A single normalized wind observation: where it is, which way it blows,
 * how fast. This is BOTH our domain object and the per-cell wire format --
 * deliberately collapsed, because it is pure data with no behavior to protect
 * (a separate DTO + mapper would teach nothing here).
 *
 * bearingDegrees is METEOROLOGICAL: the direction the wind comes FROM
 * (a "WNW" wind blows FROM the west-northwest). The renderer (Part 3) adds
 * 180 degrees to get the direction particles travel. We keep the source
 * convention faithful in the data rather than hiding a transform here.
 */
public record WindCell(
    double lat,
    double lon,
    double bearingDegrees,
    double speedMph,
    Instant fetchedAt
) {}
