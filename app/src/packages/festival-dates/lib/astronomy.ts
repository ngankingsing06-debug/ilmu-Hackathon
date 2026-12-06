/**
 * Just enough astronomy to place the Chinese lunar months: new moons (Meeus, Astronomical
 * Algorithms, ch. 49, without the planetary terms: error under a minute) and the Sun's apparent
 * longitude (Meeus ch. 25, low precision: about 0.01°, about 15 minutes of time). Dates are
 * compared as China-time (UTC+8) calendar days, which is what the Chinese calendar uses.
 */
const RAD = Math.PI / 180;
const sin = (deg: number) => Math.sin(deg * RAD);
/** TT − UT in days (about 69 s in the 2020s); enough at this precision. */
const DELTA_T = 69 / 86_400;
const UNIX_EPOCH_JD = 2_440_587.5;

/** Julian Ephemeris Day of new moon number k (k = 0 is 6 Jan 2000). */
function newMoonJde(k: number): number {
  const T = k / 1236.85;
  const jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T ** 2 - 0.00000015 * T ** 3 + 0.00000000073 * T ** 4;
  const E = 1 - 0.002516 * T - 0.0000074 * T ** 2;
  const M = 2.5534 + 29.1053567 * k - 0.0000014 * T ** 2 - 0.00000011 * T ** 3;
  const Mp = 201.5643 + 385.81693528 * k + 0.0107582 * T ** 2 + 0.00001238 * T ** 3 - 0.000000058 * T ** 4;
  const F = 160.7108 + 390.67050284 * k - 0.0016118 * T ** 2 - 0.00000227 * T ** 3 + 0.000000011 * T ** 4;
  const O = 124.7746 - 1.56375588 * k + 0.0020672 * T ** 2 + 0.00000215 * T ** 3;
  return (
    jde -
    0.4072 * sin(Mp) +
    0.17241 * E * sin(M) +
    0.01608 * sin(2 * Mp) +
    0.01039 * sin(2 * F) +
    0.00739 * E * sin(Mp - M) -
    0.00514 * E * sin(Mp + M) +
    0.00208 * E * E * sin(2 * M) -
    0.00111 * sin(Mp - 2 * F) -
    0.00057 * sin(Mp + 2 * F) +
    0.00056 * E * sin(2 * Mp + M) -
    0.00042 * sin(3 * Mp) +
    0.00042 * E * sin(M + 2 * F) +
    0.00038 * E * sin(M - 2 * F) -
    0.00024 * E * sin(2 * Mp - M) -
    0.00017 * sin(O) -
    0.00007 * sin(Mp + 2 * M) +
    0.00004 * sin(2 * Mp - 2 * F) +
    0.00004 * sin(3 * M) +
    0.00003 * sin(Mp + M - 2 * F) +
    0.00003 * sin(2 * Mp + 2 * F) -
    0.00003 * sin(Mp + M + 2 * F) +
    0.00003 * sin(Mp - M + 2 * F) -
    0.00002 * sin(Mp - M - 2 * F) -
    0.00002 * sin(3 * Mp + M) +
    0.00002 * sin(4 * Mp)
  );
}

/** The Sun's apparent ecliptic longitude in degrees [0, 360) at Julian Day `jd` (TT). */
function solarLongitude(jd: number): number {
  const T = (jd - 2451545) / 36525;
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
  const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * sin(M) + (0.019993 - 0.000101 * T) * sin(2 * M) + 0.000289 * sin(3 * M);
  const omega = 125.04 - 1934.136 * T;
  const lambda = L0 + C - 0.00569 - 0.00478 * sin(omega);
  return ((lambda % 360) + 360) % 360;
}

/** The China-time calendar date (YYYY-MM-DD) of a Julian Ephemeris Day. */
function chinaDate(jde: number): string {
  const ms = (jde - DELTA_T - UNIX_EPOCH_JD) * 86_400_000 + 8 * 3_600_000;
  return new Date(ms).toISOString().slice(0, 10);
}

const dateToJd = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000 + UNIX_EPOCH_JD;

/** The China-time date on which the Sun reaches `longitude` degrees, searching from 1 Jan of `year`. */
export function solarTermDate(year: number, longitude: number): string {
  // The Sun moves about 0.9856° a day; start from a guess and refine (Newton steps).
  let jd = dateToJd(`${year}-03-20`) + (((longitude - 0 + 360) % 360) / 360) * 365.2422;
  if (jd >= dateToJd(`${year + 1}-01-01`)) jd -= 365.2422;
  for (let i = 0; i < 20; i++) {
    let diff = longitude - solarLongitude(jd);
    diff = ((diff + 540) % 360) - 180;
    jd += diff / 0.9856;
    if (Math.abs(diff) < 1e-6) break;
  }
  return chinaDate(jd);
}

/** The China-time date of the last new moon falling on or before `date`. */
export function newMoonOnOrBefore(date: string): string {
  let k = Math.floor((dateToJd(date) - 2451550.09766) / 29.530588861) + 1;
  while (chinaDate(newMoonJde(k)) > date) k--;
  return chinaDate(newMoonJde(k));
}
