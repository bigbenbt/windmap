package com.example.windmap.nws;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

/**
 * The CLIENT: the only piece that reaches out to NWS. Per your naming
 * instinct, this is a "client" (it talks to an external service); the internal
 * computation lives in WindService/WindMapper.
 *
 * It returns TYPED response objects (NwsPointsResponse / NwsForecastResponse),
 * never a raw JsonNode - you asked for objects that match the NWS shape.
 *
 * Throws on a non-200 (e.g. the InvalidPoint that ocean cells return), so the
 * caller can catch-and-skip rather than us silently swallowing errors.
 */
@Component
public class WindClient {

    private final HttpClient http = HttpClient.newHttpClient();
    private final ObjectMapper json;
    private final String baseUrl;
    private final String userAgent;

    public WindClient(ObjectMapper json,
                      @Value("${windmap.nws.base-url}") String baseUrl,
                      @Value("${windmap.nws.user-agent}") String userAgent) {
        this.json = json;
        this.baseUrl = baseUrl;
        this.userAgent = userAgent;
    }

    /** Resolve a lat/lon to its forecast grid + land/ocean type. */
    public NwsPointsResponse points(double lat, double lon) throws Exception {
        return get("/points/" + lat + "," + lon, NwsPointsResponse.class);
    }

    /** Fetch one grid point's forecast (the period list lives here). */
    public NwsForecastResponse forecast(String gridId, int gridX, int gridY) throws Exception {
        return get("/gridpoints/" + gridId + "/" + gridX + "," + gridY + "/forecast",
                   NwsForecastResponse.class);
    }

    private <T> T get(String path, Class<T> type) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(baseUrl + path))
            .header("User-Agent", userAgent)          // NWS requires a descriptive UA
            .header("Accept", "application/geo+json")
            .GET()
            .build();
        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() != 200) {
            throw new IllegalStateException("NWS returned " + res.statusCode() + " for " + path);
        }
        return json.readValue(res.body(), type);
    }
}
