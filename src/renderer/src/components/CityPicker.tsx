import React, { useEffect, useState } from "react";
import { Check, Loader2, MapPin, Search } from "lucide-react";
import { POPULAR_CITIES } from "@shared/ai-presets";
import type { GeocodedCity, LocationInfo } from "@shared/types";

interface CityPickerProps {
  value: LocationInfo | null | undefined;
  onSelect: (location: LocationInfo) => void;
  compact?: boolean;
}

export function CityPicker({ value, onSelect, compact = false }: CityPickerProps) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<GeocodedCity[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  const currentCity = value?.locality || "上海";

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setHasSearched(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const hits = await window.dearday.weather.searchCities(q);
        if (!cancelled) {
          setResults(hits || []);
          setHasSearched(true);
        }
      } catch {
        if (!cancelled) {
          setResults([]);
          setHasSearched(true);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const handleChoose = (city: {
    name: string;
    country?: string;
    lat: number;
    lng: number;
  }) => {
    onSelect({
      locality: city.name,
      country: city.country || "中国",
      lat: city.lat,
      lng: city.lng,
    });
    setQuery("");
    setResults([]);
    setHasSearched(false);
  };

  return (
    <div className="space-y-3">
      {/* Popular City Pills */}
      <div className="flex flex-wrap gap-1.5">
        {POPULAR_CITIES.map((c) => {
          const isCurrent = currentCity === c.name;
          return (
            <button
              key={c.name}
              type="button"
              onClick={() => handleChoose(c)}
              className={`rounded-full border transition-colors ${
                compact ? "px-2.5 py-1 text-[11px]" : "px-3 py-1 text-xs"
              }`}
              style={{
                borderColor: isCurrent
                  ? "var(--accent-amber)"
                  : "var(--border-subtle)",
                backgroundColor: isCurrent
                  ? "var(--accent-amber-soft)"
                  : "var(--bg-surface)",
                color: isCurrent
                  ? "var(--accent-amber)"
                  : "var(--text-secondary)",
              }}
            >
              {c.name}
            </button>
          );
        })}
      </div>

      {/* City Name Search Input */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`搜索其他城市（当前：${currentCity}）…`}
          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 pl-8 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-amber)]"
        />
        {searching && (
          <Loader2 className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[var(--accent-amber)]" />
        )}
      </div>

      {/* Search Results */}
      {query.trim() && hasSearched && (
        <div className="flex flex-wrap gap-1.5">
          {results.length > 0 ? (
            results.map((city, idx) => {
              const subtitle = [city.admin1, city.country]
                .filter((x) => x && x !== city.name)
                .join(" · ");
              const isSelected = currentCity === city.name;
              return (
                <button
                  key={`${city.name}-${city.lat}-${idx}`}
                  type="button"
                  onClick={() => handleChoose(city)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--accent-amber)]/60 hover:text-[var(--accent-amber)]"
                >
                  <MapPin className="h-3 w-3 text-[var(--accent-amber)]" />
                  <span>{city.name}</span>
                  {subtitle && (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {subtitle}
                    </span>
                  )}
                  {isSelected && (
                    <Check className="h-3 w-3 text-[var(--accent-amber)]" />
                  )}
                </button>
              );
            })
          ) : (
            <span className="text-xs text-[var(--text-muted)]">
              未找到匹配城市，可尝试输入城市中文名或拼音
            </span>
          )}
        </div>
      )}
    </div>
  );
}
