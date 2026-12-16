# Shift Companion: mock data

Synthetic NYC ride-hail data for the Shift Companion prototype. **Everything here is invented** — no real trips, drivers or schedules. Use it to build and demo the prototype, then swap in the real NYC TLC files.

Period: 2 Nov – 29 Nov 2026 (four full weeks). Regenerate any time with `python generate.py mock_data` (seeded, so results repeat).

## Files

| File | Rows | What it holds | Screen it feeds |
|---|---|---|---|
| `trips_hvfhv_2026-11_MOCK.parquet` | ~390,000 | One row per trip. **Same columns as the TLC High Volume FHV trip records.** About 72% Uber (`HV0003`), 28% Lyft (`HV0005`). | All three |
| `zone_hour_stats.csv` | ~10,000 | Uber pickups per zone × weekday × hour: average pickups, average driver pay, pay per trip-hour, median trip length, sample size | 1 and 2 (busy zones, confidence) |
| `events.csv` | 65 | Mock events at real NYC venues, with end times and attendance. Trips data includes a matching pickup surge after each one. | 1 (proactive tip) |
| `driver_shifts.csv` | 47 | Three simulated drivers' shifts, chained from Uber trips (each pickup starts near the last drop-off), with estimated time/distance pay split | 3 (pay explained), shift total |
| `zones.csv` | 70 | Taxi zones used: ID, name, borough, approximate centre point, demand profile | Map, labels |

## The demo scenario built in

- **Friday 27 Nov, Barclays Center lets out at 9:40 PM.** Boerum Hill (zone 25) gets ~147 Uber pickups in the next hour, against 2–6 on other Fridays. This is the proactive tip on screen 1.
- **DRV-001** drives that night, 6:09 PM – 12:42 AM: 16 trips, $237 driver pay, $19 tips.
- **DRV-002** (Tue morning, from Astoria) and **DRV-003** (Sat evening, from Williamsburg) give contrasting shifts.

## What is real-shaped vs invented

| Item | Status |
|---|---|
| Trip columns, zone IDs and names | Follow the TLC schema. **Verify zone IDs against TLC's `taxi_zone_lookup.csv`, and `HV0003`/`HV0005` and base numbers against the data dictionary, before swapping.** |
| Demand patterns (office rush, nightlife Fri/Sat, airports) | Invented, but shaped to be plausible |
| Fares, driver pay, tips | Invented formulas (per-mile + per-minute + demand pressure). Not NYC's real pay rates. |
| `est_time_pay`, `est_distance_pay` | Estimates. Real public data reports only total `driver_pay`, so the prototype must label this split as an estimate. |
| Driver IDs and shifts | Simulated. Real public data has no driver IDs. |
| Events | Real venue names, invented schedules. Replace with an events API for real use. |

## Swapping in real data

1. Download monthly High Volume FHV Parquet files from the NYC TLC Trip Record Data page.
2. Point the loader at those files in place of `trips_hvfhv_2026-11_MOCK.parquet`. Column names match.
3. Re-run the `zone_hour_stats` query in `generate.py` against the real files, and rebuild shifts with the same chaining function.
4. Add the TLC zone lookup and shapefile for all 263 zones and real boundaries.

## Example queries (DuckDB)

```sql
-- Busiest zones for a weekday and hour
SELECT z.Zone, s.avg_pickups, s.sample_trips
FROM 'zone_hour_stats.csv' s JOIN 'zones.csv' z USING (LocationID)
WHERE weekday = 'Friday' AND hour = 18
ORDER BY avg_pickups DESC LIMIT 5;

-- Events ending in the next 30 minutes near a time
SELECT * FROM 'events.csv'
WHERE end_datetime BETWEEN TIMESTAMP '2026-11-27 21:15' AND TIMESTAMP '2026-11-27 21:45';

-- One driver's shift, with the estimated pay split
SELECT pickup_datetime, PULocationID, DOLocationID, trip_miles,
       driver_pay, est_time_pay, est_distance_pay, tips
FROM 'driver_shifts.csv' WHERE driver_id = 'DRV-001' ORDER BY pickup_datetime;
```
