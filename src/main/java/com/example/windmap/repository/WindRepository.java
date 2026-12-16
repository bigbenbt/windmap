package com.example.windmap.repository;

import com.example.windmap.model.WindCell;

import java.sql.Timestamp;
import java.util.List;
import javax.sql.DataSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/**
 * H2 access for wind cells. Deliberately plain JdbcTemplate rather than JPA:
 * the SQL stays visible (good for learning) and WindCell remains the single
 * object -- no @Entity / mapper split to unwrap for a one-cell slice.
 * schema.sql creates the table on startup; this just reads and writes it.
 */
@Repository
public class WindRepository {

    private final JdbcTemplate jdbc;

    public WindRepository(DataSource dataSource) {
        this.jdbc = new JdbcTemplate(dataSource);
    }

    public void save(WindCell cell) {
        jdbc.update(
            "INSERT INTO wind_cell (lat, lon, bearing_degrees, speed_mph, fetched_at) "
                + "VALUES (?, ?, ?, ?, ?)",
            cell.lat(), cell.lon(), cell.bearingDegrees(), cell.speedMph(),
            Timestamp.from(cell.fetchedAt()));
    }

    public List<WindCell> findAll() {
        RowMapper<WindCell> mapper = (rs, rowNum) -> new WindCell(
            rs.getDouble("lat"),
            rs.getDouble("lon"),
            rs.getDouble("bearing_degrees"),
            rs.getDouble("speed_mph"),
            rs.getTimestamp("fetched_at").toInstant());
        return jdbc.query(
            "SELECT lat, lon, bearing_degrees, speed_mph, fetched_at "
                + "FROM wind_cell ORDER BY id",
            mapper);
    }
}
