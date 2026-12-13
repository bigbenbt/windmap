package com.example.windmap;

import java.time.Instant;
import java.util.List;

/**
 * The top-level envelope for GET /api/wind: metadata plus the list of cells.
 * This IS a DTO (it wraps + adds response metadata), and the shape is identical
 * in 1a (one cell) and 1b (the full grid) -- the frontend never needs to know
 * how many cells are inside.
 */
public record WindResponse(
    String source,
    Instant updatedAt,
    int cellCount,
    List<WindCell> cells
) {}
