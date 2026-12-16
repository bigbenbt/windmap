package com.example.windmap.nws;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * Typed view of the NWS {@code /points/{lat},{lon}} response.
 *
 * We model ONLY the fields we consume (gridId/gridX/gridY to resolve the
 * forecast grid, and type to skip ocean). NWS returns many more; Jackson
 * ignores the rest. This is a "response object" in the sense you asked for -
 * the client returns this instead of a raw JsonNode.
 *
 * NOTE: lat/lon go IN as path parameters; they are not part of this response.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record NwsPointsResponse(Properties properties) {

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Properties(
        String gridId,
        Integer gridX,
        Integer gridY,
        String type          // "land" for land points; ocean points error out instead
    ) {}
}
