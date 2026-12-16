package com.example.windmap.model;

import java.time.Instant;
import java.util.List;

/**
 * The top-level envelope for GET /api/wind.
 *
 * Changed in 1b per your decisions:
 *   - DROPPED cellCount (it was always cells.size() - redundant).
 *   - ADDED grid: the bounding box + spacing descriptor, so the frontend can
 *     place/interpolate cells without re-deriving the lattice.
 *
 * cells stays a flat list with explicit lat/lon (our "option A"): robust and
 * self-describing; grid supplies the geometry for smooth interpolation.
 */
public record WindResponse(
    String source,
    Instant updatedAt,
    WindGrid grid,
    List<WindCell> cells
) {}
