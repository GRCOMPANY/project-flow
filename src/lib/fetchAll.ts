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
  const rows: T[] = [];
  for (let from = 0; from < maxRows; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) return { data: rows, error };
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) break;
  }
  return { data: rows, error: null };
}
