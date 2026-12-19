/**
 * Supabase entrega como máximo 1.000 filas por consulta y NO avisa cuando corta.
 * Con 22 ventas no se nota; con el histórico de un cliente real (miles de ventas)
 * las pantallas mostraban solo las 1.000 más recientes y las métricas salían mal.
 *
 * Este helper pide la consulta por bloques hasta traerlo todo.
 * Las métricas del tablero ya NO dependen de esto: se calculan en el servidor
 * (funciones metricas_ventas / metricas_inventario). Esto es para las listas.
 */
const PAGE = 1000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchAll<T = any>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  build: () => any,
  maxRows = 50000,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<{ data: T[]; error: any }> {
  // Pide las páginas en tandas paralelas (antes: una detrás de otra). La primera tanda
  // lleva 2 páginas: con 1.303 productos son 2 peticiones al mismo tiempo, no seguidas.
  const rows: T[] = [];
  let from = 0;
  let tanda = 2;
  while (from < maxRows) {
    const paginas = Array.from({ length: tanda }, (_, i) => from + i * PAGE).filter((f) => f < maxRows);
    const resultados = await Promise.all(paginas.map((f) => build().range(f, f + PAGE - 1)));
    for (const { data, error } of resultados) {
      if (error) return { data: rows, error };
      rows.push(...((data ?? []) as T[]));
      if (!data || data.length < PAGE) return { data: rows, error: null };
    }
    from += tanda * PAGE;
    tanda = 3;
  }
  return { data: rows, error: null };
}
