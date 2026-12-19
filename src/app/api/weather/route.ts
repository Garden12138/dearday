import { NextRequest, NextResponse } from "next/server";
import { getSetting } from "@/lib/settings";
import type { LocationInfo } from "@/lib/types";
import { fetchCurrentWeather, fetchHistoricalWeather } from "@/lib/weather";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const defaultLoc = getSetting<LocationInfo>("default_location", {
      locality: "上海",
      country: "中国",
      lat: 31.2304,
      lng: 121.4737,
    });

    const latParam = sp.get("lat");
    const lngParam = sp.get("lng");
    const dateParam = sp.get("date");

    const lat = latParam ? Number(latParam) : defaultLoc.lat ?? 31.2304;
    const lng = lngParam ? Number(lngParam) : defaultLoc.lng ?? 121.4737;

    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      return NextResponse.json({ error: "无效的经纬度坐标" }, { status: 400 });
    }

    const weather =
      dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
        ? await fetchHistoricalWeather(lat, lng, dateParam)
        : await fetchCurrentWeather(lat, lng);

    return NextResponse.json({
      weather,
      location: {
        ...defaultLoc,
        lat,
        lng,
      },
    });
  } catch (err) {
    console.error("GET /api/weather error:", err);
    return NextResponse.json({ weather: null }, { status: 200 });
  }
}
