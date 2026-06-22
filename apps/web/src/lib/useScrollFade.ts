import { useCallback, useRef } from 'react';

/** Bordas que podem esmaecer. `bottom` = só o pé (cards com cabeçalho sticky). */
type FadeEdges = 'both' | 'bottom';

/**
 * Affordance de rolagem reutilizável (feedback do pente-fino de UI): esconde a
 * barra de rolagem nativa e expõe um fade suave na(s) borda(s) que ainda têm
 * conteúdo escondido — uma pista discreta e **interativa** de "ainda há mais
 * para rolar", que some ao chegar no fim do card (em vez de uma barra crua).
 *
 * O hook só observa o scroll e escreve `data-scroll-fade` (`none|top|bottom|both`)
 * no elemento; o visual (o `mask-image` ancorado na viewport) vive na classe
 * `.scroll-fade` (base.css). Recalcula em scroll, resize do elemento (ResizeObserver)
 * e mutação de conteúdo (MutationObserver) — então funciona mesmo quando o card
 * cresce/encolhe (ex.: tabela do leilão expandindo).
 *
 * Usa **callback ref**, não ref-objeto: o alvo costuma montar DEPOIS do primeiro
 * render (painel atrás de `activeRide`, tabela atrás de `<SdState>` de loading) —
 * a callback liga os observers no instante em que o nó entra no DOM e desliga
 * quando sai. Emparelhar o valor devolvido com a classe `.scroll-fade` no MESMO
 * elemento rolável (`ref={callback}`).
 *
 * @param edges `both` (topo + base) ou `bottom` (só a base — preserva thead sticky).
 */
export function useScrollFade<T extends HTMLElement = HTMLElement>(
  edges: FadeEdges = 'both',
) {
  const cleanupRef = useRef<(() => void) | null>(null);

  return useCallback(
    (node: T | null) => {
      // Desliga o alvo anterior (troca de nó / desmonte).
      if (cleanupRef.current) {
        cleanupRef.current();
        cleanupRef.current = null;
      }
      if (!node) return;

      const update = () => {
        const { scrollTop, scrollHeight, clientHeight } = node;
        const slack = 2; // tolerância sub-pixel (zoom/rounding não acende o fade à toa)
        const canUp = edges === 'both' && scrollTop > slack;
        const canDown = scrollTop + clientHeight < scrollHeight - slack;
        const next =
          canUp && canDown
            ? 'both'
            : canDown
              ? 'bottom'
              : canUp
                ? 'top'
                : 'none';
        if (node.dataset.scrollFade !== next) node.dataset.scrollFade = next;
      };

      update();
      node.addEventListener('scroll', update, { passive: true });
      // Conteúdo/altura mudam sem scroll (carga assíncrona, expandir tabela, resize
      // da janela): observa os três para o fade nunca ficar dessincronizado.
      const ro = new ResizeObserver(update);
      ro.observe(node);
      const mo = new MutationObserver(update);
      mo.observe(node, { childList: true, subtree: true, characterData: true });
      window.addEventListener('resize', update);

      cleanupRef.current = () => {
        node.removeEventListener('scroll', update);
        ro.disconnect();
        mo.disconnect();
        window.removeEventListener('resize', update);
      };
    },
    [edges],
  );
}
