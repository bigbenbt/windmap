package com.example.windmap.mapper;

import com.example.windmap.model.WindCell;
import com.example.windmap.nws.NwsForecastResponse;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;

/**
 * The MAPPER: turns a typed NWS forecast into a clean WindCell. This is the
 * "internal computation" half of your client/service split - the client
 * fetches, this converts. All the messy-feed normalization lives here and
 * nowhere else:
 *
 *   - windDirection is a compass string ("WNW") -> bearing degrees (292.5)
 *   - windSpeed is a string ("5 to 10 mph")     -> a single mph number (7.5)
 *
 * Neither the controller nor the client ever see the raw strings.
 */
@Component
public class WindMapper {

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

    /** Any decimal number in the speed string ("5", "10", "7.5"). */
    private static final Pattern NUMBER = Pattern.compile("\\d+(\\.\\d+)?");

    /**
     * Normalize the current (first) period of an NWS forecast into a WindCell
     * at the given lat/lon. bearingDegrees is meteorological (wind FROM).
     */
    public WindCell toWindCell(double lat, double lon, NwsForecastResponse forecast) {
        NwsForecastResponse.Period period = forecast.properties().periods().get(0);
        double bearing = compassToDegrees(period.windDirection());
        double speed = parseSpeedMph(period.windSpeed());
        return new WindCell(lat, lon, bearing, speed, Instant.now());
    }

    /**
     * Compass string -> bearing degrees. NWS reports the 16 points ("WNW"), but
     * we also accept plain degrees, and return NaN for anything unrecognized
     * (e.g. "variable") so a weird value can never silently become a wrong
     * number. (NaN then trips WindCell's validity contract - see below.)
     */
    static double compassToDegrees(String dir) {
        if (dir == null) return Double.NaN;
        Double deg = COMPASS.get(dir.trim().toUpperCase());
        if (deg != null) return deg;
        try {
            return Double.parseDouble(dir.trim());
        } catch (NumberFormatException e) {
            return Double.NaN;
        }
    }

    /**
     * Speed string -> a single mph number. "5 mph" -> 5.0; the range
     * "5 to 10 mph" -> 7.5 (midpoint, per our design decision). NaN if no
     * number is present.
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
