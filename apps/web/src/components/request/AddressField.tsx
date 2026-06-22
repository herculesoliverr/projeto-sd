import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  Check,
  Loader2,
  LocateFixed,
  MapPin,
  Search,
  type LucideIcon,
} from 'lucide-react';
import { searchAddress, type GeoSuggestion } from '../../lib/geocode';
import './AddressField.css';

type SpecialOption = {
  id: string;
  label: string;
  icon: LucideIcon;
  run: () => void;
};

type AddressFieldProps = {
  /** Rótulo visível (ex.: "Origem"). */
  label: string;
  /** Texto atual do campo (vira `GeoPoint.label`). */
  value: string;
  onChange: (text: string) => void;
  /** Escolha de uma sugestão do Nominatim (T-PF-S6): define label + lat/lng. */
  onSelectSuggestion: (point: {
    label: string;
    lat: number;
    lng: number;
  }) => void;
  /** Opção especial: usar geolocalização do navegador. */
  onUseMyLocation: () => void;
  /** Opção especial: definir o ponto clicando no mapa. */
  onPickOnMap: () => void;
  /** Marcador exibido (A para origem, B para destino). */
  marker: 'A' | 'B';
  /** Cor do marcador (token CSS). */
  accent: string;
  /** True quando já há `lat/lng` definidos (clique/arrasto/sugestão). */
  hasPin: boolean;
  placeholder?: string;
};

const DEBOUNCE_MS = 350;
const MIN_CHARS = 3;

/**
 * Campo de endereço com **autocomplete real** via Nominatim (T-PF-S6, §6.1).
 * Ao digitar (debounce 350ms, ≥3 chars) busca sugestões; escolher uma define
 * label + lat/lng (cria/move o pino). O dropdown também oferece as ações
 * especiais "Usar minha localização" e "Definir no mapa". Navegação por teclado
 * ↑/↓/Enter/Esc percorre sugestões **e** ações. Falha/CORS/offline → sem
 * sugestões (fallback: o texto vira rótulo e o pino vem do mapa).
 */
export function AddressField({
  label,
  value,
  onChange,
  onSelectSuggestion,
  onUseMyLocation,
  onPickOnMap,
  marker,
  accent,
  hasPin,
  placeholder,
}: AddressFieldProps) {
  const inputId = useId();
  const listId = `${inputId}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [suggestions, setSuggestions] = useState<GeoSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Cleanup do debounce/fetch pendente ao desmontar.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  const actions: SpecialOption[] = [
    {
      id: 'geo',
      label: 'Usar minha localização',
      icon: LocateFixed,
      run: () => {
        onUseMyLocation();
        close();
      },
    },
    {
      id: 'map',
      label: 'Definir no mapa',
      icon: MapPin,
      run: () => {
        onPickOnMap();
        close();
      },
    },
  ];

  // Lista combinada navegável por teclado: sugestões primeiro, depois ações.
  const rows: { run: () => void }[] = [
    ...suggestions.map((sug) => ({ run: () => selectSuggestion(sug) })),
    ...actions.map((opt) => ({ run: opt.run })),
  ];

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function runSearch(text: string) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setSearching(true);
    void searchAddress(text, controller.signal).then((results) => {
      if (controller.signal.aborted) return;
      setSuggestions(results);
      setSearching(false);
      setSearched(true);
      setOpen(true);
    });
  }

  function handleChange(text: string) {
    onChange(text);
    setSearched(false);
    if (timerRef.current) clearTimeout(timerRef.current);
    abortRef.current?.abort();
    const trimmed = text.trim();
    if (trimmed.length < MIN_CHARS) {
      setSuggestions([]);
      setSearching(false);
      return;
    }
    // Debounce + ≤1 req/s: só dispara após a pausa de digitação.
    setSearching(true);
    timerRef.current = setTimeout(() => runSearch(trimmed), DEBOUNCE_MS);
  }

  function selectSuggestion(sug: GeoSuggestion) {
    onSelectSuggestion({ label: sug.label, lat: sug.lat, lng: sug.lng });
    setSuggestions([]);
    setSearched(false);
    close();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(rows.length ? 0 : -1);
        return;
      }
      setActive((current) => Math.min(current + 1, rows.length - 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return;
      setActive((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === 'Enter') {
      if (open && active >= 0 && active < rows.length) {
        // Evita submeter o formulário ao escolher uma linha do dropdown.
        event.preventDefault();
        rows[active].run();
      }
      return;
    }
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    }
  }

  const showDropdown = open;

  return (
    <div
      className="addr"
      onBlur={(event) => {
        // Fecha só quando o foco sai do campo inteiro (input + dropdown).
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          close();
        }
      }}
    >
      <label className="addr__label" htmlFor={inputId}>
        {label}
      </label>

      <div className="addr__control">
        <span
          className="addr__marker"
          style={{ ['--addr-accent' as string]: accent }}
          aria-hidden="true"
        >
          {marker}
        </span>

        <input
          id={inputId}
          className="addr__input"
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            open && active >= 0 ? `${listId}-${active}` : undefined
          }
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(event) => handleChange(event.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
        />

        {searching ? (
          <Loader2 className="addr__spin" size={15} aria-hidden="true" />
        ) : hasPin ? (
          <span className="addr__pinned" title="Definido no mapa">
            <Check size={14} aria-hidden="true" />
            no mapa
          </span>
        ) : null}
      </div>

      {showDropdown ? (
        <ul
          className="addr__menu"
          id={listId}
          role="listbox"
          aria-label={`Opções de ${label}`}
        >
          {suggestions.map((sug, index) => (
            <li
              key={`${sug.lat},${sug.lng},${index}`}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={[
                'addr__opt',
                'addr__sug',
                index === active ? 'is-active' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onMouseDown={(event) => {
                event.preventDefault();
                selectSuggestion(sug);
              }}
              onMouseEnter={() => setActive(index)}
            >
              <Search size={15} aria-hidden="true" />
              <span className="addr__sug-text">
                <span className="addr__sug-name">{sug.label}</span>
                {sug.full && sug.full !== sug.label ? (
                  <span className="addr__sug-full">{sug.full}</span>
                ) : null}
              </span>
            </li>
          ))}

          {searching ? (
            <li className="addr__status" aria-hidden="true">
              <Loader2 className="addr__spin" size={14} /> Buscando endereços…
            </li>
          ) : searched && suggestions.length === 0 ? (
            <li className="addr__status" aria-hidden="true">
              Nenhum endereço encontrado — ajuste o texto ou use o mapa.
            </li>
          ) : null}

          {actions.map((option, actionIndex) => {
            const index = suggestions.length + actionIndex;
            const Icon = option.icon;
            return (
              <li
                key={option.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className={['addr__opt', index === active ? 'is-active' : '']
                  .filter(Boolean)
                  .join(' ')}
                // onMouseDown (não onClick) roda antes do blur do input.
                onMouseDown={(event) => {
                  event.preventDefault();
                  option.run();
                }}
                onMouseEnter={() => setActive(index)}
              >
                <Icon size={16} aria-hidden="true" />
                {option.label}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
