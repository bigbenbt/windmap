package com.example.windmap.nws;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * Typed view of the NWS {@code /gridpoints/{gridId}/{x},{y}/forecast} response.
 *
 * We model ONLY what we normalize: the first period's windDirection (a compass
 * string like "WNW") and windSpeed (a string like "5 mph" or "5 to 10 mph").
 * NWS returns many more fields per period; Jackson ignores them.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record NwsForecastResponse(Properties properties) {

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Properties(List<Period> periods) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Period(
        String windDirection,   // compass: "N", "WNW", ... or plain degrees
        String windSpeed        // "5 mph" | "5 to 10 mph" | "10 to 20 mph"
    ) {}
}
