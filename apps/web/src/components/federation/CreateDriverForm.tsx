import { useState, type FormEvent } from 'react';
import { Loader2, UserPlus } from 'lucide-react';
import type { CreateDriverDto } from '@ridefleet/shared';
import { Button } from '../ui';

type CreateDriverFormProps = {
  /** Cria o motorista (a página cuida da chamada à API, toast e refresh). */
  onCreate: (data: CreateDriverDto) => Promise<void>;
};

/**
 * Criar motorista (§7.6) — nome + placa, os dois campos do `CreateDriverDto`.
 * Não há modelo do veículo no tipo `Driver`, então só placa.
 */
export function CreateDriverForm({ onCreate }: CreateDriverFormProps) {
  const [name, setName] = useState('');
  const [plate, setPlate] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const canSubmit =
    name.trim().length > 0 && plate.trim().length > 0 && !submitting;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        vehiclePlate: plate.trim().toUpperCase(),
      });
      setName('');
      setPlate('');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="fed-create" onSubmit={handleSubmit}>
      <div className="fed-create__fields">
        <label className="fed-field">
          <span className="fed-field__label">Nome do motorista</span>
          <input
            className="fed-field__input"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ex.: Ana Souza"
            autoComplete="off"
          />
        </label>
        <label className="fed-field">
          <span className="fed-field__label">Placa do veículo</span>
          <input
            className="fed-field__input"
            type="text"
            value={plate}
            onChange={(event) => setPlate(event.target.value)}
            placeholder="Ex.: ABC1D23"
            autoComplete="off"
          />
        </label>
      </div>
      <Button type="submit" disabled={!canSubmit}>
        {submitting ? (
          <Loader2 size={15} className="fed-spin" aria-hidden="true" />
        ) : (
          <UserPlus size={15} aria-hidden="true" />
        )}
        Adicionar à frota
      </Button>
    </form>
  );
}
