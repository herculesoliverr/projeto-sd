import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DependencyList,
} from 'react';

export type ApiResource<T> = {
  data: T | null;
  loading: boolean;
  error: string | null;
  /** Re-busca mostrando o loading (ex.: botão "tentar de novo"). */
  reload: () => void;
};

/**
 * Busca um recurso da API com os estados obrigatórios da §9.2 (loading/erro/dado)
 * e `reload` manual. `intervalMs` opcional re-busca EM SILÊNCIO (sem repiscar o
 * loading) — bom para os painéis "ao vivo" da Federação. O fetcher fica num ref
 * para o chamador não precisar memoizá-lo; o efeito re-dispara quando `deps` (ou o
 * reload) mudam. Erros não derrubam a UI: mantém o último dado conhecido + mensagem.
 */
export function useApiResource<T>(
  fetcher: () => Promise<T>,
  deps: DependencyList,
  options: { intervalMs?: number } = {},
): ApiResource<T> {
  const { intervalMs } = options;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let active = true;
    const run = (showLoading: boolean) => {
      if (showLoading) setLoading(true);
      fetcherRef
        .current()
        .then((result) => {
          if (!active) return;
          setData(result);
          setError(null);
        })
        .catch((err: unknown) => {
          if (!active) return;
          setError(
            err instanceof Error && err.message
              ? err.message
              : 'Falha ao carregar.',
          );
        })
        .finally(() => {
          if (active && showLoading) setLoading(false);
        });
    };
    run(true);
    const timer = intervalMs
      ? window.setInterval(() => run(false), intervalMs)
      : undefined;
    return () => {
      active = false;
      if (timer) window.clearInterval(timer);
    };
  }, [...deps, nonce, intervalMs]);

  return { data, loading, error, reload };
}
