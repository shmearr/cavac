'use client';

import { useEffect, useRef, useState } from 'react';
import type { PlaceSuggestion } from '@/lib/routing/types';
import { POPULAR_PARIS_PLACES } from '@/lib/ui/format';
import { Loader2, MapPin, Navigation, Search, TrainFront, Utensils, X } from 'lucide-react';

const FOOD_CATEGORIES = new Set([
  'Restaurant',
  'Café',
  'Bar',
  'Fast Food',
  'Bakery',
  'Ice Cream',
]);

interface DestinationSearchProps {
  value: PlaceSuggestion | null;
  placeholder: string;
  onSelect: (place: PlaceSuggestion) => void;
  onClear?: () => void;
}

export function DestinationSearch({
  value,
  placeholder,
  onSelect,
  onClear,
}: DestinationSearchProps) {
  const [query, setQuery] = useState(value?.name ?? '');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setQuery(value?.name ?? '');
  }, [value?.name]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!isOpen) return;

    if (trimmed.length < 2) {
      setSuggestions(POPULAR_PARIS_PLACES);
      setIsLoading(false);
      return;
    }

    // Don't re-search if query matches currently selected place verbatim
    if (value && trimmed === value.name) {
      return;
    }

    const timer = setTimeout(async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setIsLoading(true);

      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(trimmed)}`, {
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error('Search failed');
        const data = (await res.json()) as { results?: PlaceSuggestion[] };
        setSuggestions(data.results ?? []);
        setHighlightedIdx(0);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSuggestions([]);
        }
      } finally {
        setIsLoading(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [query, isOpen, value]);

  const handleChoose = (place: PlaceSuggestion) => {
    setQuery(place.name);
    setIsOpen(false);
    setHighlightedIdx(-1);
    onSelect(place);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || suggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && highlightedIdx >= 0 && suggestions[highlightedIdx]) {
      e.preventDefault();
      handleChoose(suggestions[highlightedIdx]);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => {
            setIsOpen(true);
            if (query.trim().length < 2) {
              setSuggestions(POPULAR_PARIS_PLACES);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label={placeholder}
          className="w-full min-h-[46px] rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-11 text-base sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 shadow-xs transition focus:border-[#003366] focus:outline-none focus:ring-2 focus:ring-[#003366]/15"
        />
        <div className="absolute right-1.5 flex items-center gap-1">
          {isLoading && <Loader2 className="h-4 w-4 animate-spin text-slate-400 mr-2" />}
          {query && !isLoading && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSuggestions(POPULAR_PARIS_PLACES);
                setIsOpen(true);
                onClear?.();
              }}
              aria-label="Clear location"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:bg-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {isOpen && (
        <div className="absolute z-40 mt-1.5 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="border-b border-slate-100 bg-slate-50/70 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {query.trim().length < 2 ? 'Popular Paris Destinations' : 'Paris & Île-de-France Matches'}
          </div>
          {suggestions.length === 0 && !isLoading ? (
            <div className="px-4 py-5 text-center text-xs text-slate-500">
              No matching Paris place, restaurant, or station found. Try a restaurant, Metro station, landmark, or street address.
            </div>
          ) : (
            <ul className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {suggestions.map((place, idx) => {
                const isActive = idx === highlightedIdx;
                return (
                  <li key={place.id}>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleChoose(place);
                      }}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      className={`flex w-full min-h-[48px] items-start gap-3 px-3.5 py-3 text-left transition ${
                        isActive ? 'bg-blue-50/70' : 'hover:bg-slate-50 active:bg-slate-100'
                      }`}
                    >
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                        {place.kind === 'station' ? (
                          <TrainFront className="h-3.5 w-3.5 text-[#003366]" />
                        ) : place.kind === 'address' ? (
                          <Navigation className="h-3.5 w-3.5 text-slate-600" />
                        ) : place.category && FOOD_CATEGORIES.has(place.category) ? (
                          <Utensils className="h-3.5 w-3.5 text-amber-600" />
                        ) : (
                          <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900">
                          {place.name}
                        </span>
                        <span className="block truncate text-xs text-slate-500">
                          {place.subtitle}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
