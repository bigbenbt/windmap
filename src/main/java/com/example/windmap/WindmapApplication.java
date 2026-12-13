package com.example.windmap;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * Entry point. Everything below this class is wired by Spring Boot:
 * the REST controller, the service that fetches + normalizes, and the
 * JdbcTemplate/H2 cache. Run with: mvn spring-boot:run  (or java -jar).
 */
@SpringBootApplication
public class WindmapApplication {

    public static void main(String[] args) {
        SpringApplication.run(WindmapApplication.class, args);
    }
}
