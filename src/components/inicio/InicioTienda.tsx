import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, Boxes, ChevronRight, FileText, Receipt } from 'lucide-react';
import { CommandCenterNav } from '@/components/command-center/CommandCenterNav';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/AuthContext';
import { useCompany } from '@/hooks/useCompany';
import { usePosConfig } from '@/hooks/usePos';
import { supabase } from '@/integrations/supabase/client';
import { fetchAll } from '@/lib/fetchAll';
import { numeroFactura, pesos, type PagoFactura } from '@/lib/pos';
import { diaBogota, hoyBogota } from '@/components/FiltroPeriodo';
import { cn } from '@/lib/utils';

/**
 * Inicio para empresas que venden en tienda (módulo inventario): lo que la dueña
 * quiere ver al abrir la app. Números del día contra ayer a la misma hora, la semana,
 * cómo entró la plata, lo que más se vende y lo que hay que reponer.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const DIA = 86_400_000;

interface Factura {
  id: string; numero: number; fecha: string; total: number; anulada: boolean;
  cliente: string | null; pagos: PagoFactura[]; cambio: number;
}
interface LineaVenta { fecha: string; cantidad: number; total: number; productoId: string | null; varianteId: string | null; nombre: string }
interface PorReponer { id: string; nombre: string; talla: string | null; color: string | null; stock: number; vendidas: number }

const sumarDias = (dia: string, n: number) =>
  new Date(new Date(`${dia}T00:00:00Z`).getTime() + n * DIA).toISOString().slice(0, 10);
const inicioDia = (dia: string) => `${dia}T00:00:00-05:00`;
/** Minutos desde la medianoche de Bogotá. */
const minutoDelDia = (iso: string) => {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date(iso)).split(':').map(Number);
  return (h % 24) * 60 + m;
};

function useDatosInicio() {
  const { companyId } = useCompany();
  const hoy = hoyBogota();
  return useQuery({
    queryKey: ['inicio-tienda', companyId, hoy],
    enabled: !!companyId,
    staleTime: 60_000,
    refetchInterval: 120_000,
    queryFn: async () => {
      const desde14 = inicioDia(sumarDias(hoy, -13));
      const desde30 = inicioDia(sumarDias(hoy, -29));
      const [fac, ven] = await Promise.all([
        fetchAll(() => db.from('invoices')
          .select('id, numero, fecha, total, estado, cliente_nombre, pagos, forma_pago, cambio')
          .eq('company_id', companyId).gte('fecha', desde14)
          .order('fecha', { ascending: false }).order('id', { ascending: true })),
        fetchAll(() => db.from('sales')
          .select('sale_date, quantity, total_amount, product_id, variant_id, product:products(name)')
          .eq('company_id', companyId).gte('sale_date', desde30)
          .order('sale_date', { ascending: false }).order('id', { ascending: true })),
      ]);
      if (fac.error) throw fac.error;
      if (ven.error) throw ven.error;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const facturas: Factura[] = (fac.data as any[]).map((f) => ({
        id: f.id, numero: Number(f.numero), fecha: f.fecha, total: Number(f.total) || 0,
        anulada: f.estado === 'anulada', cliente: f.cliente_nombre, cambio: Number(f.cambio) || 0,
        pagos: Array.isArray(f.pagos) && f.pagos.length
          ? f.pagos.map((p: PagoFactura) => ({ ...p, valor: Number(p.valor) || 0 }))
          : f.forma_pago ? [{ forma: f.forma_pago, valor: Number(f.total) || 0 }] : [],
      }));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const lineas: LineaVenta[] = (ven.data as any[]).map((s) => ({
        fecha: s.sale_date, cantidad: Number(s.quantity) || 0, total: Number(s.total_amount) || 0,
        productoId: s.product_id, varianteId: s.variant_id, nombre: s.product?.name ?? 'Sin nombre',
      }));

      // Por reponer: tallas/colores que se vendieron en 30 días y quedan con 0 o 1.
      const vendidasPorVariante = new Map<string, number>();
      for (const l of lineas) if (l.varianteId) vendidasPorVariante.set(l.varianteId, (vendidasPorVariante.get(l.varianteId) ?? 0) + l.cantidad);
      const ids = [...vendidasPorVariante.keys()];
      const porReponer: PorReponer[] = [];
      for (let i = 0; i < ids.length; i += 150) {
        const { data, error } = await db.from('product_variants')
          .select('id, talla, color, stock, product:products(name)')
          .eq('company_id', companyId).eq('activo', true).lte('stock', 1)
          .in('id', ids.slice(i, i + 150));
        if (error) throw error;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for (const v of (data ?? []) as any[]) {
          porReponer.push({ id: v.id, nombre: v.product?.name ?? '', talla: v.talla, color: v.color, stock: Number(v.stock) || 0, vendidas: vendidasPorVariante.get(v.id) ?? 0 });
        }
      }
      porReponer.sort((a, b) => b.vendidas - a.vendidas || a.stock - b.stock);
      return { facturas, lineas, porReponer };
    },
  });
}

function Variacion({ actual, antes, sufijo }: { actual: number; antes: number; sufijo: string }) {
  if (antes <= 0) return <p className="text-xs text-muted-foreground mt-1 truncate">{actual > 0 ? `Sin ventas ${sufijo}` : '—'}</p>;
  const pct = Math.round(((actual - antes) / antes) * 100);
  const sube = pct >= 0;
  return (
    <p className={cn('text-xs mt-1 flex items-center gap-0.5 truncate', sube ? 'text-emerald-700' : 'text-red-700')}>
      {sube ? <ArrowUpRight className="h-3.5 w-3.5 shrink-0" /> : <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />}
      {sube ? '+' : ''}{pct}% <span className="text-muted-foreground ml-1 truncate">{sufijo}</span>
    </p>
  );
}

function Tarjeta({ titulo, valor, children }: { titulo: string; valor: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3.5 md:p-4 min-w-0">
      <p className="text-xs text-muted-foreground truncate">{titulo}</p>
      <p className="text-xl md:text-2xl font-semibold tabular-nums tracking-tight mt-1 truncate">{valor}</p>
      {children}
    </div>
  );
}

function Seccion({ titulo, accion, children, className }: { titulo: string; accion?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-xl border border-border bg-card', className)}>
      <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2">
        <h2 className="font-sans text-sm font-semibold tracking-normal">{titulo}</h2>
        {accion}
      </div>
      <div className="px-4 pb-4">{children}</div>
    </section>
  );
}

const VerTodo = ({ to, children = 'Ver todo' }: { to: string; children?: React.ReactNode }) => (
  <Link to={to} className="text-xs text-muted-foreground hover:text-foreground flex items-center">{children}<ChevronRight className="h-3.5 w-3.5" /></Link>
);

export function InicioTienda() {
  const { profile } = useAuth();
  const { config } = usePosConfig();
  const { data, isLoading } = useDatosInicio();
  const hoy = hoyBogota();
  const ayer = sumarDias(hoy, -1);

  const r = useMemo(() => {
    const facturas = (data?.facturas ?? []).filter((f) => !f.anulada);
    const ahora = minutoDelDia(new Date().toISOString());
    const deHoy = facturas.filter((f) => diaBogota(f.fecha) === hoy);
    const deAyer = facturas.filter((f) => diaBogota(f.fecha) === ayer);
    const ayerAEstaHora = deAyer.filter((f) => minutoDelDia(f.fecha) <= ahora);
    const suma = (fs: Factura[]) => fs.reduce((s, f) => s + f.total, 0);

    // Semana: lunes a hoy, contra los mismos días de la semana pasada.
    const dow = (new Date(`${hoy}T00:00:00Z`).getUTCDay() + 6) % 7;
    const lunes = sumarDias(hoy, -dow);
    const lunesPasado = sumarDias(lunes, -7);
    const hoyPasado = sumarDias(hoy, -7);
    const semana = facturas.filter((f) => { const d = diaBogota(f.fecha); return d >= lunes && d <= hoy; });
    const semanaPasada = facturas.filter((f) => { const d = diaBogota(f.fecha); return d >= lunesPasado && d <= hoyPasado; });

    // Últimos 7 días para el gráfico.
    const dias = Array.from({ length: 7 }, (_, i) => sumarDias(hoy, i - 6));
    const grafico = dias.map((d) => {
      const fecha = new Date(`${d}T12:00:00Z`);
      return {
        dia: d === hoy ? 'Hoy' : fecha.toLocaleDateString('es-CO', { weekday: 'short', timeZone: 'UTC' }).replace('.', ''),
        etiqueta: fecha.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }),
        total: suma(facturas.filter((f) => diaBogota(f.fecha) === d)),
      };
    });

    // Cómo entró la plata hoy (el cambio sale del efectivo).
    const pagos = new Map<string, number>();
    for (const f of deHoy) {
      for (const p of f.pagos) { const k = p.cuenta ? `${p.forma} · ${p.cuenta}` : p.forma; pagos.set(k, (pagos.get(k) ?? 0) + p.valor); }
      if (f.cambio > 0) pagos.set('Efectivo', (pagos.get('Efectivo') ?? 0) - f.cambio);
    }

    // Lo más vendido en 7 días, por prenda.
    const desde7 = sumarDias(hoy, -6);
    const top = new Map<string, { nombre: string; unidades: number; total: number }>();
    for (const l of data?.lineas ?? []) {
      if (diaBogota(l.fecha) < desde7) continue;
      const k = l.productoId ?? l.nombre;
      const t = top.get(k) ?? { nombre: l.nombre, unidades: 0, total: 0 };
      t.unidades += l.cantidad; t.total += l.total;
      top.set(k, t);
    }

    const totalHoy = suma(deHoy);
    return {
      totalHoy, totalAyerHora: suma(ayerAEstaHora), nHoy: deHoy.length, nAyerHora: ayerAEstaHora.length,
      ticket: deHoy.length ? totalHoy / deHoy.length : 0,
      ticketAyer: deAyer.length ? suma(deAyer) / deAyer.length : 0,
      semana: suma(semana), semanaPasada: suma(semanaPasada),
      grafico, maxGrafico: Math.max(...grafico.map((g) => g.total), 0),
      pagos: [...pagos.entries()].sort((a, b) => b[1] - a[1]),
      top: [...top.values()].sort((a, b) => b.unidades - a.unidades).slice(0, 5),
      ultimas: (data?.facturas ?? []).slice(0, 5),
    };
  }, [data, hoy, ayer]);

  const hora = new Date().getHours();
  const saludo = hora < 12 ? 'Buenos días' : hora < 18 ? 'Buenas tardes' : 'Buenas noches';
  const fechaLarga = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Bogota' });
  const nombre = profile?.fullName?.split(' ')[0];
  const fmtHora = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit' });

  return (
    <div className="min-h-screen bg-background">
      <CommandCenterNav />
      <main className="max-w-6xl mx-auto px-4 py-5 md:px-8 md:py-8 space-y-4 md:space-y-5">
        <header className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground first-letter:uppercase">{fechaLarga}</p>
            <h1 className="text-xl md:text-2xl font-semibold tracking-tight truncate">{saludo}{nombre ? `, ${nombre}` : ''}</h1>
          </div>
          <Button asChild className="hidden md:inline-flex"><Link to="/facturar"><Receipt className="h-4 w-4 mr-1.5" />Facturar</Link></Button>
        </header>

        <Button asChild size="lg" className="md:hidden w-full h-12 text-base"><Link to="/facturar"><Receipt className="h-5 w-5 mr-2" />Nueva factura</Link></Button>

        {isLoading ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[92px] rounded-xl" />)}</div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Tarjeta titulo="Vendido hoy" valor={pesos(r.totalHoy)}><Variacion actual={r.totalHoy} antes={r.totalAyerHora} sufijo="vs ayer" /></Tarjeta>
            <Tarjeta titulo="Facturas hoy" valor={String(r.nHoy)}><Variacion actual={r.nHoy} antes={r.nAyerHora} sufijo="vs ayer" /></Tarjeta>
            <Tarjeta titulo="Ticket promedio" valor={pesos(r.ticket)}><Variacion actual={r.ticket} antes={r.ticketAyer} sufijo="vs ayer" /></Tarjeta>
            <Tarjeta titulo="Esta semana" valor={pesos(r.semana)}><Variacion actual={r.semana} antes={r.semanaPasada} sufijo="vs semana pasada" /></Tarjeta>
          </div>
        )}

        <div className="grid gap-4 md:gap-5 lg:grid-cols-3">
          <Seccion titulo="Últimos 7 días" className="lg:col-span-2" accion={<VerTodo to="/facturas">Facturas</VerTodo>}>
            {isLoading ? <Skeleton className="h-44 w-full" /> : r.maxGrafico === 0 ? (
              <div className="h-44 rounded-lg border border-dashed border-border flex items-center justify-center text-sm text-muted-foreground">Todavía no hay facturas en estos días.</div>
            ) : (
              <div className="h-44 -mx-1">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={r.grafico} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                    <XAxis dataKey="dia" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                    <Tooltip
                      cursor={{ fill: 'hsl(var(--secondary))' }}
                      content={({ active, payload }) => active && payload?.length ? (
                        <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-md">
                          <p className="font-medium first-letter:uppercase">{payload[0].payload.etiqueta}</p>
                          <p className="tabular-nums">{pesos(payload[0].payload.total)}</p>
                        </div>
                      ) : null}
                    />
                    <Bar dataKey="total" isAnimationActive={false} radius={[6, 6, 0, 0]} fill="hsl(var(--foreground))" maxBarSize={44} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Seccion>

          <Seccion titulo="Cómo entró la plata hoy">
            {r.pagos.length === 0 ? <p className="text-sm text-muted-foreground">Aún no hay pagos hoy.</p> : (
              <ul className="space-y-2">
                {r.pagos.map(([k, v]) => (
                  <li key={k} className="flex justify-between gap-3 text-sm"><span className="truncate">{k}</span><span className="tabular-nums font-medium">{pesos(v)}</span></li>
                ))}
                <li className="flex justify-between gap-3 text-sm border-t border-border pt-2 font-semibold"><span>Total</span><span className="tabular-nums">{pesos(r.totalHoy)}</span></li>
              </ul>
            )}
          </Seccion>
        </div>

        <div className="grid gap-4 md:gap-5 lg:grid-cols-3">
          <Seccion titulo="Lo más vendido · 7 días" accion={<VerTodo to="/sales">Ventas</VerTodo>}>
            {r.top.length === 0 ? <p className="text-sm text-muted-foreground">Sin ventas esta semana.</p> : (
              <ol className="space-y-2.5">
                {r.top.map((t, i) => (
                  <li key={t.nombre + i} className="flex items-center gap-3 text-sm">
                    <span className="h-6 w-6 rounded-md bg-secondary text-xs font-semibold flex items-center justify-center shrink-0">{i + 1}</span>
                    <span className="flex-1 min-w-0 truncate">{t.nombre}</span>
                    <span className="text-muted-foreground tabular-nums shrink-0">{t.unidades} und</span>
                  </li>
                ))}
              </ol>
            )}
          </Seccion>

          <Seccion titulo="Para reponer" accion={<VerTodo to="/inventario">Inventario</VerTodo>}>
            <p className="text-xs text-muted-foreground -mt-1 mb-2.5">Se vendieron este mes y quedan 0 o 1.</p>
            {(data?.porReponer.length ?? 0) === 0 ? <p className="text-sm text-muted-foreground">Nada urgente por reponer.</p> : (
              <ul className="space-y-2.5">
                {data!.porReponer.slice(0, 6).map((v) => (
                  <li key={v.id} className="flex items-center gap-3 text-sm">
                    <Boxes className="h-4 w-4 text-muted-foreground shrink-0" />
                    <span className="flex-1 min-w-0 truncate">{[v.nombre, v.talla && `T. ${v.talla}`, v.color].filter(Boolean).join(' · ')}</span>
                    <span className={cn('text-xs font-medium rounded-md px-1.5 py-0.5 shrink-0', v.stock <= 0 ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800')}>
                      {v.stock <= 0 ? 'Agotado' : 'Queda 1'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Seccion>

          <Seccion titulo="Últimas facturas" accion={<VerTodo to="/facturas" />}>
            {r.ultimas.length === 0 ? <p className="text-sm text-muted-foreground">Todavía no hay facturas.</p> : (
              <ul className="divide-y divide-border -my-1">
                {r.ultimas.map((f) => (
                  <li key={f.id} className={cn('flex items-center gap-3 py-2 text-sm', f.anulada && 'opacity-50 line-through')}>
                    <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="font-medium tabular-nums leading-tight">{config ? numeroFactura(config, f.numero) : f.numero}</p>
                      <p className="text-xs text-muted-foreground truncate">{f.cliente || 'Sin cliente'} · {diaBogota(f.fecha) === hoy ? fmtHora(f.fecha) : new Date(f.fecha).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' })}</p>
                    </div>
                    <span className="tabular-nums font-medium shrink-0">{pesos(f.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Seccion>
        </div>
      </main>
    </div>
  );
}
