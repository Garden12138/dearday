"use client";

import React from "react";
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  MoonStar,
  Wind,
} from "lucide-react";
import type { WeatherInfo } from "@/lib/types";

export function WeatherBadge({
  weather,
  compact = false,
}: {
  weather: WeatherInfo | null | undefined;
  compact?: boolean;
}) {
  if (!weather?.condition) return null;

  const iconClass = compact ? "h-3.5 w-3.5" : "h-4 w-4";
  const renderIcon = () => {
    switch (weather.icon) {
      case "rain":
        return <CloudRain className={iconClass} />;
      case "snow":
        return <CloudSnow className={iconClass} />;
      case "fog":
        return <CloudFog className={iconClass} />;
      case "storm":
        return <CloudLightning className={iconClass} />;
      case "wind":
        return <Wind className={iconClass} />;
      case "cloudy":
        return <Cloud className={iconClass} />;
      default:
        return <MoonStar className={iconClass} />;
    }
  };

  return (
    <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
      <span className="text-[var(--accent-amber)]/85">{renderIcon()}</span>
      <span>{weather.condition}</span>
      {weather.tempC != null && (
        <span className="tabular-nums opacity-85">{weather.tempC}°C</span>
      )}
    </span>
  );
}
