import { useId, useState, type KeyboardEvent } from 'react';
import { Check, LocateFixed, MapPin, type LucideIcon } from 'lucide-react';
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
  /** Texto atual do campo (vira `GeoPoint.label` — geocoding é opcional, §6.1). */
  value: string;
  onChange: (text: string) => void;
  /** Opção especial: usar geolocalização do navegador. */
  onUseMyLocation: () => void;
  /** Opção especial: definir o ponto clicando no mapa. */
  onPickOnMap: () => void;
  /** Marcador exibido (A para origem, B para destino). */
  marker: 'A' | 'B';
  /** Cor do marcador (token CSS). */
  accent: string;
  /** True quando já há `lat/lng` definidos (clique/arrasto no mapa). */
  hasPin: boolean;
  placeholder?: string;
};

/**
 * Campo de endereço com autocomplete (§6.1). Sem geocoding (Nominatim é
 * opcional, [DEP]): o texto digitado vira rótulo (`GeoPoint.label`) e o
 * pin/lat/lng vêm do clique/arrasto no mapa. O dropdown oferece as ações
 * especiais "Usar minha localização" e "Definir no mapa". Navegação por
 * teclado ↑/↓/Enter/Esc (Esc fecha).
 */
export function AddressField({
  label,
  value,
  onChange,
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

  const options: SpecialOption[] = [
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

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(0);
        return;
      }
      setActive((current) => Math.min(current + 1, options.length - 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return;
      setActive((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === 'Enter') {
      if (open && active >= 0) {
        // Evita submeter o formulário ao escolher uma opção do dropdown.
        event.preventDefault();
        options[active].run();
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
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
        />

        {hasPin ? (
          <span className="addr__pinned" title="Definido no mapa">
            <Check size={14} aria-hidden="true" />
            no mapa
          </span>
        ) : null}
      </div>

      {open ? (
        <ul className="addr__menu" id={listId} role="listbox" aria-label={`Opções de ${label}`}>
          {options.map((option, index) => {
            const Icon = option.icon;
            return (
              <li
                key={option.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className={['addr__opt', index === active ? 'is-active' : ''].filter(Boolean).join(' ')}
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
          <li className="addr__hint" aria-hidden="true">
            Sem busca de endereço: o texto vira rótulo; ajuste o pino no mapa.
          </li>
        </ul>
      ) : null}
    </div>
  );
}
