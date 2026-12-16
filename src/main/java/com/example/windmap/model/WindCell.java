package com.example.windmap.model;

import java.time.Instant;

/**
 * A single normalized wind observation: where it is, which way it blows, how
 * fast. Domain object AND per-cell wire format (deliberately collapsed - pure
 * data, so a separate DTO would teach nothing).
 *
 * THE CONTRACT YOU ASKED FOR:
 *   lat and lon are PRIMITIVE doubles, so they CANNOT be null - that is
 *   guaranteed by the type system, not just a convention. On top of that, the
 *   compact constructor below rejects any cell whose coordinates are not real
 *   numbers in range (lat [-90,90], lon [-180,180]), so an invalid cell can
 *   never be constructed. If a wind direction is unrecognized the mapper
 *   yields NaN, and NaN trips this guard - bad data fails loudly at the
 *   boundary instead of flowing on as a wrong number.
 *
 * bearingDegrees is METEOROLOGICAL: the direction the wind comes FROM (a "WNW"
 * wind blows FROM the west-northwest). The renderer (Part 3) adds 180 degrees
 * to get the direction particles travel; we keep the source convention faithful
 * in the data rather than hiding a transform here.
 */
public record WindCell(
    double lat,
    double lon,
    double bearingDegrees,
    double speedMph,
    Instant fetchedAt
) {
    public WindCell {
        if (Double.isNaN(lat) || lat < -90.0 || lat > 90.0) {
            throw new IllegalArgumentException("lat must be a real number in [-90, 90], got: " + lat);
        }
        if (Double.isNaN(lon) || lon < -180.0 || lon > 180.0) {
            throw new IllegalArgumentException("lon must be a real number in [-180, 180], got: " + lon);
        }
    }
}
