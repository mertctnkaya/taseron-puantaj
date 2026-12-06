import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, MapPin, Search, X } from 'lucide-react';
import { searchMasterStops } from '@/lib/turkishSearch';
import type { MasterStop } from '@/types/database';

interface SearchableStopSelectProps {
  stops: MasterStop[];
  value: string | null;
  onChange: (slug: string | null) => void;
  placeholder?: string;
  disabled?: boolean;
}

export function SearchableStopSelect({
  stops,
  value,
  onChange,
  placeholder = 'Durak Seçilmedi',
  disabled = false,
}: SearchableStopSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedStop = useMemo(
    () => (value ? stops.find((s) => s.slug === value) || null : null),
    [stops, value],
  );

  const filteredStops = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return stops;
    return searchMasterStops(stops, trimmed);
  }, [stops, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }

    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 10);

    const handleMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  function handleSelect(slug: string | null) {
    setOpen(false);
    if (slug !== (value || null)) {
      onChange(slug);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className="flex min-h-[42px] w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-gray-300 bg-white px-2.5 text-left text-sm text-gray-900 hover:border-gray-400 focus:border-slate-700 focus:outline-none disabled:cursor-not-allowed disabled:bg-gray-100 disabled:opacity-75"
      >
        <span className={`truncate ${selectedStop ? 'text-gray-900' : 'text-gray-600'}`}>
          {selectedStop
            ? `${selectedStop.canonical_name} (${selectedStop.district})`
            : placeholder}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open ? (
        <div className="absolute left-0 z-50 mt-1 w-full min-w-[260px] rounded-lg border border-gray-300 bg-white shadow-lg sm:left-auto sm:right-0 sm:w-80">
          <div className="border-b border-gray-200 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Durak, ilçe veya takma ad ara..."
                className="min-h-[36px] w-full rounded-md border border-gray-300 bg-white pl-8 pr-7 text-sm text-gray-900 focus:border-slate-700 focus:outline-none"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Aramayı temizle"
                  className="absolute right-2 top-2 cursor-pointer text-gray-400 hover:text-gray-600"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          </div>

          <div className="max-h-60 divide-y divide-gray-100 overflow-y-auto">
            <button
              type="button"
              onClick={() => handleSelect(null)}
              className={`flex min-h-[40px] w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-sm hover:bg-gray-50 ${
                !value ? 'bg-slate-50 font-semibold text-slate-900' : 'text-gray-600'
              }`}
            >
              <span>{placeholder}</span>
              {!value ? <Check className="h-4 w-4 shrink-0 text-slate-700" /> : null}
            </button>

            {filteredStops.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-gray-500">
                Eşleşen durak bulunamadı.
              </div>
            ) : (
              filteredStops.map((st) => {
                const isSelected = value === st.slug;
                return (
                  <button
                    key={st.slug}
                    type="button"
                    onClick={() => handleSelect(st.slug)}
                    className={`flex min-h-[42px] w-full cursor-pointer items-start gap-2 px-3 py-2 text-left hover:bg-gray-50 ${
                      isSelected ? 'bg-slate-50 font-semibold' : ''
                    }`}
                  >
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm text-gray-900">{st.canonical_name}</span>
                        <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-700">
                          {st.district}
                        </span>
                      </div>
                      {st.address ? (
                        <div className="truncate text-xs font-normal text-gray-500">
                          {st.address}
                        </div>
                      ) : null}
                    </div>
                    {isSelected ? (
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-slate-800" />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
