-- The wind-field cache. One row per grid cell.
-- Spring Boot runs this automatically on startup for the embedded H2.
CREATE TABLE IF NOT EXISTS wind_cell (
    id               BIGINT AUTO_INCREMENT PRIMARY KEY,
    lat              DOUBLE PRECISION NOT NULL,
    lon              DOUBLE PRECISION NOT NULL,
    bearing_degrees  DOUBLE PRECISION NOT NULL,  -- meteorological: where wind comes FROM
    speed_mph        DOUBLE PRECISION NOT NULL,
    fetched_at       TIMESTAMP NOT NULL
);
