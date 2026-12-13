package com.example.windmap;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

/**
 * The normalization boundary: this is where the messy NWS feed stops being
 * NWS's problem and starts being ours. It fetches a grid point, resolves it
 * to the forecast grid, pulls the current period, and converts the raw
 * compass-string / speed-range into a clean WindCell. Nothing below this line
 * ever sees the raw feed -- the controller and client only meet WindCell.
 *
 * HTTP uses the JDK's own HttpClient and JSON uses the injected Jackson
 * ObjectMapper, both chosen for transparency in 1a (no hidden Spring HTTP
 * abstraction to learn yet).
 */
@Service
public class WindService {

    /** The 16 compass points NWS reports, mapped to bearing degrees. */
    private static final Map<String, Double> COMPASS = Map.ofEntries(
        Map.entry("N", 0.0),     Map.entry("NNE", 22.5),
        Map.entry("NE", 45.0),   Map.entry("ENE", 67.5),
        Map.entry("E", 90.0),    Map.entry("ESE", 112.5),
        Map.entry("SE", 135.0),  Map.entry("SSE", 157.5),
        Map.entry("S", 180.0),   Map.entry("SSW", 202.5),
        Map.entry("SW", 225.0),  Map.entry("WSW", 247.5),
        Map.entry("W", 270.0),   Map.entry("WNW", 292.5),
        Map.entry("NW", 315.0),  Map.entry("NNW", 337.5));

    /** Any decimal integer in the speed string ("5", "10", "7.5"). */
    private static final Pattern NUMBER = Pattern.compile("\\d+(\\.\\d+)?");

    private final WindRepository repository;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newHttpClient();
    private final String baseUrl;
    private final String userAgent;
    private final double demoLat;
    private final double demoLon;

    public WindService(WindRepository repository,
                       ObjectMapper json,
                       @Value("${windmap.nws.base-url}") String baseUrl,
                       @Value("${windmap.nws.user-agent}") String userAgent,
                       @Value("${windmap.demo.lat}") double demoLat,
                       @Value("${windmap.demo.lon}") double demoLon) {
        this.repository = repository;
        this.json = json;
        this.baseUrl = baseUrl;
        this.userAgent = userAgent;
        this.demoLat = demoLat;
        this.demoLon = demoLon;
    }

    /** Populate the cache with the demo cell once the app is ready. */
    @EventListener(ApplicationReadyEvent.class)
    public void seedDemoCell() {
        try {
            repository.save(fetchAndNormalize(demoLat, demoLon));
        } catch (Exception e) {
            // Never let a fetch failure stop the app from starting; the
            // endpoint just reports an empty field until a refresh succeeds.
            System.err.println("[windmap] demo seed failed: " + e);
        }
    }

    /**
     * The full pipeline for one point: resolve lat/lon to the NWS forecast
     * grid, fetch that grid point's forecast, and normalize the current
     * period into a WindCell. This is the method 1b will call per grid cell.
     */
    public WindCell fetchAndNormalize(double lat, double lon) throws Exception {
        // Step 1: resolve a lat/lon to its forecast grid coordinates.
        JsonNode props = get("/points/" + lat + "," + lon).get("properties");
        String gridId = props.get("gridId").asText();
        int gx = props.get("gridX").asInt();
        int gy = props.get("gridY").asInt();

        // Step 2: fetch that grid point's forecast; take the current period.
        JsonNode period0 = get("/gridpoints/" + gridId + "/" + gx + "," + gy + "/forecast")
            .get("properties").get("periods").get(0);

        // Step 3: normalize the raw compass string + speed range.
        double bearing = compassToDegrees(period0.get("windDirection").asText());
        double speed = parseSpeedMph(period0.get("windSpeed").asText());
        return new WindCell(lat, lon, bearing, speed, Instant.now());
    }

    /** Read the whole cached field and wrap it in the response envelope. */
    public WindResponse currentField() {
        List<WindCell> cells = repository.findAll();
        Instant updatedAt = cells.isEmpty() ? null : cells.get(0).fetchedAt();
        return new WindResponse("NWS", updatedAt, cells.size(), cells);
    }

    /** A GET against the NWS API, parsed to JSON. Throws on non-200. */
    private JsonNode get(String path) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(baseUrl + path))
            .header("User-Agent", userAgent)   // NWS requires a descriptive UA
            .header("Accept", "application/geo+json")
            .GET()
            .build();
        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() != 200) {
            throw new IllegalStateException("NWS returned " + res.statusCode() + " for " + path);
        }
        return json.readTree(res.body());
    }

    /**
     * Compass string -> bearing degrees. NWS reports the 16 points ("WNW"),
     * but we also accept plain degrees and return NaN for "variable" so a
     * weird value can never silently become a wrong number.
     */
    static double compassToDegrees(String dir) {
        if (dir == null) return Double.NaN;
        Double deg = COMPASS.get(dir.trim().toUpperCase());
        if (deg != null) return deg;
        try {
            return Double.parseDouble(dir.trim());
        } catch (NumberFormatException e) {
            return Double.NaN;   // e.g. "variable"
        }
    }

    /**
     * Speed string -> a single mph number. "5 mph" -> 5.0; the range
     * "5 to 10 mph" -> 7.5 (midpoint, per our design decision). Returns NaN
     * if no number is present.
     */
    static double parseSpeedMph(String speed) {
        if (speed == null) return Double.NaN;
        Matcher m = NUMBER.matcher(speed);
        List<Double> nums = new ArrayList<>();
        while (m.find()) nums.add(Double.parseDouble(m.group()));
        if (nums.isEmpty()) return Double.NaN;
        if (nums.size() == 1) return nums.get(0);
        return (nums.get(0) + nums.get(1)) / 2.0;   // range -> midpoint
    }
}
