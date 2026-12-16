package com.example.windmap.config;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Self-documenting API metadata. springdoc-openapi reads this OpenAPI bean and
 * serves the machine-readable spec at /v3/api-docs plus an interactive Swagger
 * UI at /swagger-ui/index.html. The title/description/version below are what
 * show up in those docs; the endpoint and request/response schemas are
 * generated automatically from the controllers and records, so there is no
 * separate spec file to keep in sync.
 */
@Configuration
public class OpenApiConfig {

    @Bean
    public OpenAPI windmapOpenAPI() {
        return new OpenAPI().info(new Info()
            .title("Wind Map API")
            .description("NWS-derived wind field over a CONUS grid: a flat list of "
                + "wind cells plus a grid descriptor (bounding box + spacing). "
                + "Data source: National Weather Service (api.weather.gov), no API key.")
            .version("1.0.0"));
    }
}
