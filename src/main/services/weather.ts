import { POPULAR_CITIES } from "@shared/ai-presets";
import type { GeocodedCity, WeatherInfo } from "@shared/types";

export function mapWmoCodeToWeather(
  code: number | null | undefined,
  isNight = true
): { condition: string; icon: WeatherInfo["icon"] } {
  if (code == null) return { condition: isNight ? "静夜" : "晴", icon: "clear" };
  if (code === 0) return { condition: isNight ? "晴夜" : "晴朗", icon: "clear" };
  if (code === 1 || code === 2) {
    return { condition: isNight ? "微云夜空" : "少云", icon: "cloudy" };
  }
  if (code === 3) return { condition: "阴天", icon: "cloudy" };
  if (code === 45 || code === 48) return { condition: "薄雾", icon: "fog" };
  if (code >= 51 && code <= 57) return { condition: "毛毛细雨", icon: "rain" };
  if (code >= 61 && code <= 65) {
    return {
      condition: code === 61 ? "小雨" : code === 63 ? "中雨" : "大雨",
      icon: "rain",
    };
  }
  if (code >= 66 && code <= 67) return { condition: "冻雨", icon: "rain" };
  if (code >= 71 && code <= 77) {
    return { condition: code <= 73 ? "小雪" : "大雪", icon: "snow" };
  }
  if (code >= 80 && code <= 82) return { condition: "阵雨", icon: "rain" };
  if (code >= 85 && code <= 86) return { condition: "阵雪", icon: "snow" };
  if (code >= 95) return { condition: "雷阵雨", icon: "storm" };
  return { condition: "多云", icon: "cloudy" };
}

export async function fetchCurrentWeather(
  lat: number,
  lng: number
): Promise<WeatherInfo | null> {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
      lat
    )}&longitude=${encodeURIComponent(
      lng
    )}&current=temperature_2m,weather_code,is_day&timezone=auto`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) return null;
    const data = (await res.json()) as {
      current?: {
        weather_code?: number;
        temperature_2m?: number;
        is_day?: number;
      };
    };
    const current = data?.current;
    if (!current) return null;

    const weatherCode =
      typeof current.weather_code === "number" ? current.weather_code : null;
    const tempC =
      typeof current.temperature_2m === "number"
        ? Math.round(current.temperature_2m)
        : null;
    const isNight = current.is_day === 0;
    const mapped = mapWmoCodeToWeather(weatherCode, isNight);

    return {
      condition: mapped.condition,
      tempC,
      weatherCode,
      icon: mapped.icon,
      isHistoricalBackfill: false,
    };
  } catch {
    return null;
  }
}

export async function fetchHistoricalWeather(
  lat: number,
  lng: number,
  dateStr: string
): Promise<WeatherInfo | null> {
  try {
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${encodeURIComponent(
      lat
    )}&longitude=${encodeURIComponent(
      lng
    )}&start_date=${dateStr}&end_date=${dateStr}&daily=weather_code,temperature_2m_mean,temperature_2m_max,temperature_2m_min&timezone=auto`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) return null;
    const data = (await res.json()) as {
      daily?: {
        weather_code?: number[];
        temperature_2m_mean?: number[];
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
      };
    };
    const daily = data?.daily;
    if (!daily) return null;

    const weatherCode = Array.isArray(daily.weather_code)
      ? daily.weather_code[0]
      : null;
    const meanTemp = Array.isArray(daily.temperature_2m_mean)
      ? daily.temperature_2m_mean[0]
      : Array.isArray(daily.temperature_2m_max) &&
          Array.isArray(daily.temperature_2m_min)
        ? (daily.temperature_2m_max[0] + daily.temperature_2m_min[0]) / 2
        : null;
    const tempC =
      typeof meanTemp === "number" && !Number.isNaN(meanTemp)
        ? Math.round(meanTemp)
        : null;

    const mapped = mapWmoCodeToWeather(weatherCode, true);
    return {
      condition: mapped.condition,
      tempC,
      weatherCode,
      icon: mapped.icon,
      isHistoricalBackfill: true,
    };
  } catch {
    return null;
  }
}

/**
 * Free city name geocoding (no API key required) with built-in popular city fallback.
 */
export async function searchCitiesByName(query: string): Promise<GeocodedCity[]> {
  const q = query.trim();
  if (!q) {
    return POPULAR_CITIES.map((c) => ({
      name: c.name,
      country: c.country,
      lat: c.lat,
      lng: c.lng,
    }));
  }

  const localHits: GeocodedCity[] = POPULAR_CITIES.filter(
    (c) =>
      c.name.toLowerCase().includes(q.toLowerCase()) ||
      c.country.toLowerCase().includes(q.toLowerCase())
  ).map((c) => ({
    name: c.name,
    country: c.country,
    lat: c.lat,
    lng: c.lng,
  }));

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      q
    )}&count=8&language=zh&format=json`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) return localHits;
    const data = (await res.json()) as {
      results?: Array<{
        name: string;
        admin1?: string;
        country?: string;
        latitude: number;
        longitude: number;
      }>;
    };

    const remote: GeocodedCity[] = (data.results || []).map((r) => ({
      name: r.name,
      admin1: r.admin1,
      country: r.country,
      lat: Number(r.latitude.toFixed(4)),
      lng: Number(r.longitude.toFixed(4)),
    }));

    // Merge local matches first, then unique remote matches
    const seen = new Set(localHits.map((c) => `${c.name}-${c.country || ""}`));
    const merged = [...localHits];
    for (const r of remote) {
      const key = `${r.name}-${r.country || ""}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(r);
      }
    }
    return merged.slice(0, 8);
  } catch {
    return localHits;
  }
}
