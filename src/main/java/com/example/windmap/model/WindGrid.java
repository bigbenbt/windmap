package com.example.windmap.model;

/**
 * The grid descriptor carried in the WindResponse envelope: the bounding box
 * the cells were sampled over, plus the spacing. This is the "bounding box +
 * spacing" metadata you asked for - enough for the frontend to reconstruct
 * where every cell sits and to interpolate smoothly across the field, with the
 * flat cell list staying the source of truth.
 *
 * Cells are generated on a regular lat/lon lattice (latMin + i*dLat), so the
 * spacing is exact by construction - the frontend can rely on it.
 */
public record WindGrid(
    double latMin,
    double latMax,
    double lonMin,
    double lonMax,
    double dLat,     // spacing between rows (degrees of latitude)
    double dLon      // spacing between columns (degrees of longitude)
) {}
