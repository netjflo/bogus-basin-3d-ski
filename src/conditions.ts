// Live mountain weather from Open-Meteo (free, no key, CORS-enabled). Summit = Shafer Butte area,
// base = Simplot Lodge. Values are model nowcasts for that point and elevation, labelled as such.
export type Wx = { temp: number; feels: number; wind: number; gust: number; dir: number; code: number; snow24: number; vis?: number };
export type Conditions = { summit: Wx; base: Wx; sunrise: number; sunset: number; fetched: number; hourly: { t: number; temp: number; gust: number; snow: number }[] };
const PTS = { summit: { lat: 43.7718, lon: -116.0882, elev: 2290 }, base: { lat: 43.7645, lon: -116.1032, elev: 1880 } };
const url = (p: { lat: number; lon: number; elev: number }) => 'https://api.open-meteo.com/v1/forecast?latitude=' + p.lat + '&longitude=' + p.lon + '&elevation=' + p.elev +
  '&current=temperature_2m,apparent_temperature,wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code&hourly=temperature_2m,wind_gusts_10m,snowfall&daily=sunrise,sunset&past_days=1&forecast_days=2' +
  '&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=America%2FDenver&timeformat=unixtime';
const KEY = 'bb3d.wx';
export async function loadConditions(force = false): Promise<Conditions> {
  try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); if (!force && c && Date.now() - c.fetched < 10 * 60e3) return c; } catch { /* */ }
  const [s, b] = await Promise.all([fetch(url(PTS.summit)).then((r) => r.json()), fetch(url(PTS.base)).then((r) => r.json())]);
  const now = Date.now() / 1000;
  const wx = (j: any): Wx => {
    const h = j.hourly; let snow = 0; h.time.forEach((t: number, i: number) => { if (t <= now && t > now - 86400) snow += h.snowfall[i] || 0; });
    const c = j.current; return { temp: c.temperature_2m, feels: c.apparent_temperature, wind: c.wind_speed_10m, gust: c.wind_gusts_10m, dir: c.wind_direction_10m, code: c.weather_code, snow24: snow };
  };
  const d = s.daily; const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Denver' });
  let di = d.time.findIndex((t: number) => new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: 'America/Denver' }) === today); if (di < 0) di = 0;
  const hourly = s.hourly.time.map((t: number, i: number) => ({ t: t * 1000, temp: s.hourly.temperature_2m[i], gust: s.hourly.wind_gusts_10m[i], snow: s.hourly.snowfall[i] })).filter((x: any) => x.t >= Date.now() - 3600e3).slice(0, 12);
  const c: Conditions = { summit: wx(s), base: wx(b), sunrise: d.sunrise[di] * 1000, sunset: d.sunset[di] * 1000, fetched: Date.now(), hourly };
  localStorage.setItem(KEY, JSON.stringify(c));
  return c;
}
export const WMO: Record<number, string> = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Rain showers', 81: 'Rain showers', 82: 'Heavy showers',
  85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm, hail', 99: 'Thunderstorm, hail' };
export const windWord = (g: number) => g >= 45 ? 'Lift holds likely' : g >= 30 ? 'Gusty on the ridges' : g >= 18 ? 'Breezy up top' : 'Calm';
