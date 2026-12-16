"""
Mock data generator for the Shift Companion prototype.

Writes NYC-style ride-hail data whose trip columns match the NYC TLC
High Volume FHV trip records, so the real monthly files can replace the
mock trips later without code changes. Everything here is SYNTHETIC.

Usage:  python generate.py [output_dir]
"""
import sys
import math
from pathlib import Path

import numpy as np
import pandas as pd
import duckdb

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "mock_data")
OUT.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(42)

START = pd.Timestamp("2026-11-02")  # a Monday
DAYS = 28                           # four full weeks
TRIPS_PER_DAY = 14000               # across the zones below (real NYC: far more)

# --------------------------------------------------------------------------
# Zones: TLC taxi-zone IDs and names (verify against taxi_zone_lookup.csv
# before swapping in real data). Coordinates are approximate centroids.
# --------------------------------------------------------------------------
Z = [
    # id, name, borough, lat, lon, profile
    (4, "Alphabet City", "Manhattan", 40.7258, -73.9776, "nightlife"),
    (13, "Battery Park City", "Manhattan", 40.7116, -74.0158, "res_m"),
    (24, "Bloomingdale", "Manhattan", 40.7990, -73.9680, "res_m"),
    (41, "Central Harlem", "Manhattan", 40.8090, -73.9470, "res_m"),
    (43, "Central Park", "Manhattan", 40.7820, -73.9650, "tourist"),
    (45, "Chinatown", "Manhattan", 40.7158, -73.9970, "res_m"),
    (48, "Clinton East", "Manhattan", 40.7620, -73.9890, "nightlife"),
    (50, "Clinton West", "Manhattan", 40.7660, -73.9960, "res_m"),
    (68, "East Chelsea", "Manhattan", 40.7450, -73.9990, "res_m"),
    (74, "East Harlem North", "Manhattan", 40.8010, -73.9380, "res_m"),
    (75, "East Harlem South", "Manhattan", 40.7920, -73.9440, "res_m"),
    (79, "East Village", "Manhattan", 40.7270, -73.9850, "nightlife"),
    (87, "Financial District North", "Manhattan", 40.7080, -74.0070, "office"),
    (88, "Financial District South", "Manhattan", 40.7040, -74.0130, "office"),
    (90, "Flatiron", "Manhattan", 40.7410, -73.9900, "office"),
    (100, "Garment District", "Manhattan", 40.7530, -73.9900, "office"),
    (107, "Gramercy", "Manhattan", 40.7370, -73.9840, "res_m"),
    (113, "Greenwich Village North", "Manhattan", 40.7320, -73.9970, "nightlife"),
    (114, "Greenwich Village South", "Manhattan", 40.7280, -74.0000, "nightlife"),
    (125, "Hudson Sq", "Manhattan", 40.7260, -74.0080, "res_m"),
    (137, "Kips Bay", "Manhattan", 40.7410, -73.9780, "res_m"),
    (140, "Lenox Hill East", "Manhattan", 40.7660, -73.9560, "res_m"),
    (141, "Lenox Hill West", "Manhattan", 40.7680, -73.9640, "res_m"),
    (142, "Lincoln Square East", "Manhattan", 40.7730, -73.9820, "tourist"),
    (143, "Lincoln Square West", "Manhattan", 40.7760, -73.9880, "res_m"),
    (144, "Little Italy/NoLiTa", "Manhattan", 40.7210, -73.9960, "nightlife"),
    (148, "Lower East Side", "Manhattan", 40.7170, -73.9860, "nightlife"),
    (151, "Manhattan Valley", "Manhattan", 40.7980, -73.9650, "res_m"),
    (158, "Meatpacking/West Village West", "Manhattan", 40.7380, -74.0070, "nightlife"),
    (161, "Midtown Center", "Manhattan", 40.7580, -73.9780, "office"),
    (162, "Midtown East", "Manhattan", 40.7560, -73.9700, "office"),
    (163, "Midtown North", "Manhattan", 40.7640, -73.9780, "office"),
    (164, "Midtown South", "Manhattan", 40.7490, -73.9850, "office"),
    (166, "Morningside Heights", "Manhattan", 40.8100, -73.9610, "res_m"),
    (170, "Murray Hill", "Manhattan", 40.7480, -73.9770, "office"),
    (186, "Penn Station/Madison Sq West", "Manhattan", 40.7500, -73.9930, "office"),
    (211, "SoHo", "Manhattan", 40.7230, -74.0020, "nightlife"),
    (229, "Sutton Place/Turtle Bay North", "Manhattan", 40.7570, -73.9640, "office"),
    (230, "Times Sq/Theatre District", "Manhattan", 40.7590, -73.9860, "tourist"),
    (231, "TriBeCa/Civic Center", "Manhattan", 40.7170, -74.0070, "res_m"),
    (233, "UN/Turtle Bay South", "Manhattan", 40.7500, -73.9700, "office"),
    (234, "Union Sq", "Manhattan", 40.7360, -73.9910, "nightlife"),
    (236, "Upper East Side North", "Manhattan", 40.7780, -73.9530, "res_m"),
    (237, "Upper East Side South", "Manhattan", 40.7710, -73.9600, "res_m"),
    (238, "Upper West Side North", "Manhattan", 40.7930, -73.9720, "res_m"),
    (239, "Upper West Side South", "Manhattan", 40.7840, -73.9780, "res_m"),
    (246, "West Chelsea/Hudson Yards", "Manhattan", 40.7520, -74.0030, "tourist"),
    (249, "West Village", "Manhattan", 40.7340, -74.0040, "nightlife"),
    (261, "World Trade Center", "Manhattan", 40.7110, -74.0120, "office"),
    (262, "Yorkville East", "Manhattan", 40.7760, -73.9450, "res_m"),
    (263, "Yorkville West", "Manhattan", 40.7800, -73.9500, "res_m"),
    (17, "Bedford", "Brooklyn", 40.6910, -73.9560, "res_o"),
    (25, "Boerum Hill", "Brooklyn", 40.6860, -73.9850, "res_o"),
    (33, "Brooklyn Heights", "Brooklyn", 40.6960, -73.9950, "res_o"),
    (61, "Crown Heights North", "Brooklyn", 40.6740, -73.9450, "res_o"),
    (65, "Downtown Brooklyn/MetroTech", "Brooklyn", 40.6930, -73.9860, "res_o"),
    (66, "DUMBO/Vinegar Hill", "Brooklyn", 40.7030, -73.9880, "res_o"),
    (80, "East Williamsburg", "Brooklyn", 40.7140, -73.9370, "nightlife"),
    (97, "Fort Greene", "Brooklyn", 40.6900, -73.9740, "res_o"),
    (112, "Greenpoint", "Brooklyn", 40.7300, -73.9510, "res_o"),
    (181, "Park Slope", "Brooklyn", 40.6720, -73.9780, "res_o"),
    (255, "Williamsburg (North Side)", "Brooklyn", 40.7190, -73.9570, "nightlife"),
    (256, "Williamsburg (South Side)", "Brooklyn", 40.7090, -73.9600, "nightlife"),
    (7, "Astoria", "Queens", 40.7640, -73.9230, "res_o"),
    (129, "Jackson Heights", "Queens", 40.7550, -73.8840, "res_o"),
    (132, "JFK Airport", "Queens", 40.6413, -73.7781, "airport"),
    (138, "LaGuardia Airport", "Queens", 40.7769, -73.8740, "airport"),
    (146, "Long Island City/Queens Plaza", "Queens", 40.7500, -73.9400, "res_o"),
    (226, "Sunnyside", "Queens", 40.7430, -73.9210, "res_o"),
    (247, "West Concourse", "Bronx", 40.8290, -73.9230, "res_o"),
]
zones = pd.DataFrame(Z, columns=["LocationID", "Zone", "Borough", "lat", "lon", "profile"])
zones["service_zone"] = np.where(zones.profile == "airport", "Airports",
                         np.where(zones.Borough == "Manhattan", "Yellow Zone", "Boro Zone"))
CBD = set(zones.loc[(zones.Borough == "Manhattan") & (zones.lat < 40.7685), "LocationID"])

# Demand shape by profile: hour-of-day curve (relative) and day-of-week multiplier (Mon..Sun)
H = {
    "office":    [2,1,1,1,1,2,5,10,14,12,9,8,9,9,8,9,11,14,13,10,8,6,4,3],
    "nightlife": [10,9,7,4,2,1,1,2,3,3,4,5,6,6,6,6,7,8,9,10,11,12,13,12],
    "tourist":   [4,3,2,1,1,1,2,4,6,7,8,9,10,10,10,10,11,12,12,13,14,13,10,6],
    "res_m":     [3,2,1,1,1,2,6,11,12,9,7,6,6,6,6,7,8,9,9,9,8,7,5,4],
    "res_o":     [4,3,2,1,1,2,5,9,10,8,6,5,5,5,5,6,7,8,8,8,8,8,7,5],
    "airport":   [3,2,1,1,2,4,7,9,9,9,9,9,10,11,12,13,13,13,12,11,10,9,7,5],
}
DOW = {
    "office":    [1.05,1.1,1.1,1.1,1.0,0.45,0.35],
    "nightlife": [0.65,0.7,0.8,0.95,1.45,1.6,1.0],
    "tourist":   [0.8,0.85,0.9,0.95,1.2,1.35,1.1],
    "res_m":     [1.0,1.0,1.0,1.0,1.05,0.95,0.9],
    "res_o":     [0.95,0.95,0.95,1.0,1.15,1.2,1.0],
    "airport":   [1.1,0.95,0.95,1.05,1.15,0.9,1.15],
}
# Late-night spillover: Fri/Sat nightlife keeps going past midnight into Sat/Sun 0-3h
WEIGHT = {"office": 3.0, "nightlife": 2.2, "tourist": 2.5, "res_m": 1.6, "res_o": 1.0, "airport": 4.0}

def hav_miles(lat1, lon1, lat2, lon2):
    r = 3958.8
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dphi, dl = p2 - p1, np.radians(lon2 - lon1)
    a = np.sin(dphi/2)**2 + np.cos(p1)*np.cos(p2)*np.sin(dl/2)**2
    return 2*r*np.arcsin(np.sqrt(a))

lat, lon = zones.lat.values, zones.lon.values
D = hav_miles(lat[:, None], lon[:, None], lat[None, :], lon[None, :])
attract = zones.profile.map(WEIGHT).values
dest_p = attract[None, :] / (D + 0.8) ** 1.6
np.fill_diagonal(dest_p, dest_p.diagonal() * 0.35)
dest_p = dest_p / dest_p.sum(axis=1, keepdims=True)

# --------------------------------------------------------------------------
# Events (mock). Venue names are real places; schedules are invented.
# --------------------------------------------------------------------------
VENUES = [
    ("Madison Square Garden", 186, 19000),
    ("Barclays Center", 25, 17000),
    ("Radio City Music Hall", 161, 6000),
    ("Lincoln Center", 142, 4000),
    ("Terminal 5", 50, 3000),
    ("Brooklyn Steel", 80, 1800),
    ("Beacon Theatre", 239, 2800),
]
KINDS = ["Basketball game", "Concert", "Hockey game", "Comedy show", "Theatre", "Concert"]
ev = []
for d in range(DAYS):
    day = START + pd.Timedelta(days=d)
    for name, zid, cap in VENUES:
        p = 0.45 if day.dayofweek >= 4 else 0.25
        if rng.random() < p:
            end_h = rng.choice([21.5, 22.0, 22.25, 22.5, 23.0])
            end = day + pd.Timedelta(hours=float(end_h)) + pd.Timedelta(minutes=int(rng.integers(-10, 11)))
            att = int(cap * rng.uniform(0.6, 0.98))
            ev.append((name, zid, rng.choice(KINDS), end - pd.Timedelta(hours=2.5), end, att))
# Guarantee the demo scenario: Friday 27 Nov, Barclays lets out ~9:40 PM
ev.append(("Barclays Center", 25, "Basketball game",
           pd.Timestamp("2026-11-27 19:30"), pd.Timestamp("2026-11-27 21:40"), 16800))
events = pd.DataFrame(ev, columns=["venue", "LocationID", "event_type", "start_datetime", "end_datetime", "attendance"])
events = events.drop_duplicates(["venue", "start_datetime"]).sort_values("start_datetime").reset_index(drop=True)
events.insert(0, "event_id", [f"EV{i:04d}" for i in range(len(events))])

# --------------------------------------------------------------------------
# Trips
# --------------------------------------------------------------------------
w = zones.profile.map(WEIGHT).values
w = w / w.sum()
rows_pu, rows_ts = [], []
for d in range(DAYS):
    day = START + pd.Timedelta(days=d)
    dow = day.dayofweek
    for i, prof in enumerate(zones.profile):
        curve = np.array(H[prof], float)
        curve = curve / curve.sum()
        mult = DOW[prof][dow]
        lam = TRIPS_PER_DAY * w[i] * curve * mult
        if prof == "nightlife" and dow in (5, 6):  # Sat/Sun early hours = Fri/Sat night
            lam[:4] *= 1.6
        counts = rng.poisson(lam)
        for h, c in enumerate(counts):
            if c:
                rows_pu.append(np.full(c, zones.LocationID[i]))
                rows_ts.append(day.value + (h * 3600 + rng.uniform(0, 3600, c)) * 1e9)

# Event surges: extra pickups at the venue in the hour after it lets out
for _, e in events.iterrows():
    n = rng.poisson(e.attendance * 0.012)
    mins = rng.gamma(2.0, 9.0, n).clip(0, 75)
    rows_pu.append(np.full(n, e.LocationID))
    rows_ts.append(e.end_datetime.value + mins * 60e9)

pu = np.concatenate(rows_pu)
ts = pd.to_datetime(np.concatenate(rows_ts).astype("int64"))
n = len(pu)
idx = pd.Series(range(len(zones)), index=zones.LocationID)
pu_i = idx[pu].values
cum = dest_p[pu_i].cumsum(axis=1)
do_i = (cum < rng.random(n)[:, None]).sum(axis=1).clip(0, len(zones) - 1)
do = zones.LocationID.values[do_i]

miles = (D[pu_i, do_i] * rng.uniform(1.2, 1.45, n) + rng.uniform(0.3, 1.2, n)).round(2)
hour = ts.hour.values
rush = np.isin(hour, [8, 9, 16, 17, 18, 19])
mph = np.where(rush, rng.uniform(7, 11, n), rng.uniform(10, 17, n))
mph = np.where(np.isin(hour, range(0, 6)), rng.uniform(16, 24, n), mph)
trip_time = (miles / mph * 3600 + rng.uniform(60, 240, n)).round().astype(int)

wait_s = rng.gamma(2.2, 110, n).clip(45, 1200)
board_s = rng.uniform(20, 180, n)
pickup = ts
on_scene = pickup - pd.to_timedelta(board_s, unit="s")
request = on_scene - pd.to_timedelta(wait_s, unit="s")
dropoff = pickup + pd.to_timedelta(trip_time, unit="s")

# Demand pressure per zone-hour raises fares (a stand-in for dynamic pricing)
key = pd.Series(pu).astype(str) + "_" + pd.Series(ts.floor("h").astype("int64")).astype(str)
pressure = key.map(key.value_counts()).values
pressure = pressure / np.median(pressure)
surge = np.clip(1 + 0.25 * (pressure - 1), 0.9, 2.2)

minutes = trip_time / 60
base_fare = ((2.75 + 1.95 * miles + 0.80 * minutes) * surge * rng.uniform(0.95, 1.08, n)).round(2)
airport = np.isin(pu, [132, 138]) | np.isin(do, [132, 138])
pu_b = zones.set_index("LocationID").Borough[pu].values
do_b = zones.set_index("LocationID").Borough[do].values
tolls = np.where(airport & ((pu_b == "Manhattan") | (do_b == "Manhattan")), 6.94, 0.0)
bcf = (base_fare * 0.0275).round(2)
sales_tax = (base_fare * 0.08875).round(2)
congestion = np.where((pu_b == "Manhattan") | (do_b == "Manhattan"), 2.75, 0.0)
airport_fee = np.where(np.isin(pu, [132, 138]), 2.50, 0.0)
cbd_fee = np.where(np.isin(pu, list(CBD)) | np.isin(do, list(CBD)), 1.50, 0.0)
# Driver pay: per-mile + per-minute floor, plus a share of surge (mock rates)
driver_pay = ((1.31 * miles + 0.64 * minutes) * (1 + 0.55 * (surge - 1)) * rng.uniform(1.0, 1.12, n)).round(2)
tips = np.where(rng.random(n) < 0.24, (base_fare * rng.uniform(0.10, 0.22, n)).round(2), 0.0)

uber = rng.random(n) < 0.72
trips = pd.DataFrame({
    "hvfhs_license_num": np.where(uber, "HV0003", "HV0005"),
    "dispatching_base_num": np.where(uber, "B03404", "B03406"),
    "originating_base_num": np.where(uber, "B03404", None),
    "request_datetime": request.round("s"),
    "on_scene_datetime": on_scene.round("s"),
    "pickup_datetime": pickup.round("s"),
    "dropoff_datetime": dropoff.round("s"),
    "PULocationID": pu.astype("int64"),
    "DOLocationID": do.astype("int64"),
    "trip_miles": miles,
    "trip_time": trip_time,
    "base_passenger_fare": base_fare,
    "tolls": tolls,
    "bcf": bcf,
    "sales_tax": sales_tax,
    "congestion_surcharge": congestion,
    "airport_fee": airport_fee,
    "tips": tips,
    "driver_pay": driver_pay,
    "shared_request_flag": "N",
    "shared_match_flag": "N",
    "access_a_ride_flag": "N",
    "wav_request_flag": np.where(rng.random(n) < 0.01, "Y", "N"),
    "wav_match_flag": "N",
    "cbd_congestion_fee": cbd_fee,
}).sort_values("pickup_datetime").reset_index(drop=True)

# --------------------------------------------------------------------------
# Simulated driver shifts (public data has no driver IDs, so these are chained
# from Uber trips: each next pickup starts near the last drop-off).
# --------------------------------------------------------------------------
ub = trips[trips.hvfhs_license_num == "HV0003"].copy()
ub["trip_index"] = ub.index
near = {z: set(zones.LocationID.values[np.argsort(D[idx[z]])[:4]]) for z in zones.LocationID}
taken = set()

def chain(driver_id, start, end, zone):
    out, t = [], pd.Timestamp(start)
    while t < pd.Timestamp(end):
        win = ub[(ub.request_datetime >= t) & (ub.request_datetime < t + pd.Timedelta(minutes=20))
                 & (ub.PULocationID.isin(near[zone])) & (~ub.trip_index.isin(taken))]
        if win.empty:
            t += pd.Timedelta(minutes=5)
            continue
        r = win.iloc[0]
        taken.add(r.trip_index)
        out.append({"driver_id": driver_id, "trip_index": int(r.trip_index),
                    "idle_minutes_before": round((r.request_datetime - t).total_seconds() / 60, 1)})
        t, zone = r.dropoff_datetime + pd.Timedelta(minutes=float(rng.uniform(1, 4))), int(r.DOLocationID)
    return out

shift_rows = []
shift_rows += chain("DRV-001", "2026-11-27 18:00", "2026-11-28 00:30", 181)  # Fri night, Park Slope start
shift_rows += chain("DRV-002", "2026-11-24 06:30", "2026-11-24 13:00", 7)    # Tue morning, Astoria start
shift_rows += chain("DRV-003", "2026-11-28 15:00", "2026-11-28 23:00", 255)  # Sat evening, Williamsburg start
shifts = pd.DataFrame(shift_rows).merge(trips, left_on="trip_index", right_index=True)

# Estimated pay split (public data reports only the total). Mock rates, scaled to sum to driver_pay.
raw_t = 0.64 * shifts.trip_time / 60
raw_d = 1.31 * shifts.trip_miles
shifts["est_time_pay"] = (shifts.driver_pay * raw_t / (raw_t + raw_d)).round(2)
shifts["est_distance_pay"] = (shifts.driver_pay - shifts.est_time_pay).round(2)
shifts["wait_minutes"] = ((shifts.pickup_datetime - shifts.on_scene_datetime).dt.total_seconds() / 60).round(1)

# --------------------------------------------------------------------------
# Write files + precomputed zone x weekday x hour stats
# --------------------------------------------------------------------------
zones.to_csv(OUT / "zones.csv", index=False)
events.to_csv(OUT / "events.csv", index=False)
trips.to_parquet(OUT / "trips_hvfhv_2026-11_MOCK.parquet", index=False)
shifts.to_csv(OUT / "driver_shifts.csv", index=False)

con = duckdb.connect()
con.execute(f"""
COPY (
  SELECT PULocationID AS LocationID,
         dayname(pickup_datetime) AS weekday,
         hour(pickup_datetime) AS hour,
         COUNT(*) / 4.0 AS avg_pickups,
         ROUND(AVG(driver_pay), 2) AS avg_driver_pay,
         ROUND(SUM(driver_pay) / (SUM(trip_time) / 3600.0), 2) AS pay_per_trip_hour,
         ROUND(MEDIAN(trip_time) / 60.0, 1) AS median_trip_minutes,
         COUNT(*) AS sample_trips
  FROM read_parquet('{OUT / "trips_hvfhv_2026-11_MOCK.parquet"}')
  WHERE hvfhs_license_num = 'HV0003'
  GROUP BY ALL ORDER BY LocationID, weekday, hour
) TO '{OUT / "zone_hour_stats.csv"}' (HEADER)
""")

print(f"trips: {len(trips):,}  events: {len(events)}  shift trips: {len(shifts)}  zones: {len(zones)}")
