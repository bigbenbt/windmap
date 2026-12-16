package com.example.windmap.service;

import com.example.windmap.mapper.WindMapper;
import com.example.windmap.model.WindCell;
import com.example.windmap.model.WindGrid;
import com.example.windmap.model.WindResponse;
import com.example.windmap.nws.NwsForecastResponse;
import com.example.windmap.nws.NwsPointsResponse;
import com.example.windmap.nws.WindClient;
import com.example.windmap.repository.WindRepository;

import java.time.Instant;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

/**
 * The SERVICE: internal computation + orchestration. Per your client/service
 * split, this is the "service" - it does NOT reach out to NWS itself (that is
 * WindClient) and does NOT normalize the raw feed (that is WindMapper). It
 * coordinates: walk the grid, ask the client for each point, hand land points
 * to the mapper, cache the results, and serve the field.
 *
 * Grid seeding runs on a background daemon thread when the app is ready, so the
 * server is up immediately and the cache warms underneath it (the endpoint
 * serves whatever is cached so far). Cells are walked on a regular lat/lon
 * lattice - lat = latMin + row*dLat - so spacing is exact by construction,
 * which is what lets the frontend rely on it.
 */
@Service
public class WindService {

    private static final Logger log = LoggerFactory.getLogger(WindService.class);
    private final WindClient client;
    private final WindMapper mapper;
    private final WindRepository repository;
    private final WindGrid grid;
    private final long delayMs;

    public WindService(WindClient client,
                       WindMapper mapper,
                       WindRepository repository,
                       @Value("${windmap.grid.latMin}") double latMin,
                       @Value("${windmap.grid.latMax}") double latMax,
                       @Value("${windmap.grid.lonMin}") double lonMin,
                       @Value("${windmap.grid.lonMax}") double lonMax,
                       @Value("${windmap.grid.dLat}") double dLat,
                       @Value("${windmap.grid.dLon}") double dLon,
                       @Value("${windmap.grid.delayMs}") long delayMs) {
        this.client = client;
        this.mapper = mapper;
        this.repository = repository;
        this.grid = new WindGrid(latMin, latMax, lonMin, lonMax, dLat, dLon);
        this.delayMs = delayMs;
    }

    /** Kick off grid seeding on a daemon thread once the app is ready. */
    @EventListener(ApplicationReadyEvent.class)
    public void seedGridInBackground() {
        Thread seed = new Thread(this::seedGrid, "windmap-grid-seed");
        seed.setDaemon(true);
        seed.start();
    }

    /**
     * Walk the CONUS lattice and cache a WindCell for every LAND point.
     * Ocean / out-of-coverage points are skipped: NWS answers them with an
     * InvalidPoint error (which the client throws) or a non-"land" type.
     * A short pause between points keeps us a polite citizen of the NWS API.
     */
    void seedGrid() {
        int rows = (int) Math.floor((grid.latMax() - grid.latMin()) / grid.dLat()) + 1;
        int cols = (int) Math.floor((grid.lonMax() - grid.lonMin()) / grid.dLon()) + 1;
        int total = rows * cols;
        long t0 = System.currentTimeMillis();
        System.out.printf("[windmap] seeding grid: %d x %d = %d points (spacing %.2f deg)%n",
                rows, cols, total, grid.dLat());

        int seeded = 0, skipped = 0;
        for (int r = 0; r < rows; r++) {
            double lat = grid.latMin() + r * grid.dLat();
            for (int c = 0; c < cols; c++) {
                double lon = grid.lonMin() + c * grid.dLon();
                try {
                    NwsPointsResponse pts = client.points(lat, lon);
                    if (!"land".equalsIgnoreCase(pts.properties().type())) {
                        skipped++;                       // ocean / non-land
                    } else {
                        NwsForecastResponse fc = client.forecast(
                                pts.properties().gridId(),
                                pts.properties().gridX(),
                                pts.properties().gridY());
                        repository.save(mapper.toWindCell(lat, lon, fc));
                        seeded++;
                    }
                } catch (Exception e) {
                    log.error(e.getMessage(), e.getStackTrace());
                    skipped++;                           // InvalidPoint or a transient fetch error
                }
//                pause();
            }
        }
        long secs = (System.currentTimeMillis() - t0) / 1000;
        System.out.printf("[windmap] grid seeded: %d land cells, %d skipped, in %ds%n",
                seeded, skipped, secs);
    }

    private void pause() {
        if (delayMs <= 0) return;
        try {
            Thread.sleep(delayMs);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** Read the whole cached field and wrap it in the envelope (grid + cells). */
    public WindResponse currentField() {
        List<WindCell> cells = repository.findAll();
        Instant updatedAt = cells.stream()
                .map(WindCell::fetchedAt)
                .max(Instant::compareTo)
                .orElse(null);
        return new WindResponse("NWS", updatedAt, grid, cells);
    }
}
