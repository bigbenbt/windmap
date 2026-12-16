package com.example.windmap.web;

import com.example.windmap.model.WindResponse;
import com.example.windmap.service.WindService;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The only endpoint in 1a: GET /api/wind returns the cached field wrapped in
 * the envelope. It hands back a WindResponse and lets Jackson do the
 * serialization -- no JSON building by hand.
 */
@RestController
@RequestMapping("/api")
public class WindController {

    private final WindService service;

    public WindController(WindService service) {
        this.service = service;
    }

    @GetMapping("/wind")
    public WindResponse wind() {
        return service.currentField();
    }
}
