import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Minus, Plus, Printer, ScanBarcode, Search, Trash2, UserRound, X, Settings2 } from 'lucide-react';
import { CommandCenterNav } from '@/components/command-center/CommandCenterNav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useCompany } from '@/hooks/useCompany';
import {
  useAsesores, usePosConfig, useVariantes, buscarVariantes, buscarCliente, registrarFactura,
  descripcionVariante, CLIENTE_VACIO, type ClienteFactura, type Variante,
} from '@/hooks/usePos';
import { htmlTiquete, imprimirTiquete, numeroFactura, pesos, type PagoFactura } from '@/lib/pos';

interface LineaCarrito { variante: Variante; cantidad: number; descuento: number }

const recordar = (clave: string, valor?: string) => {
  try {
    if (valor === undefined) return localStorage.getItem(clave) ?? '';
    localStorage.setItem(clave, valor);
  } catch { /* navegador sin almacenamiento: no pasa nada */ }
  return valor ?? '';
};

const aNumero = (s: string) => Number(s.replace(/[^\d]/g, '')) || 0;

export default function Facturar() {
  const { toast } = useToast();
  const { isAdmin } = useAuth();
  const { companyId } = useCompany();
  const qc = useQueryClient();
  const { config } = usePosConfig();
  const { data: variantes = [], isLoading: cargandoVariantes } = useVariantes();
  const { data: asesores = [] } = useAsesores();

  const [busqueda, setBusqueda] = useState('');
  const [carrito, setCarrito] = useState<LineaCarrito[]>([]);
  const [cliente, setCliente] = useState<ClienteFactura>(CLIENTE_VACIO);
  const [clienteEncontrado, setClienteEncontrado] = useState(false);
  const [masDatos, setMasDatos] = useState(false);
  const [asesorId, setAsesorId] = useState('');
  const [canal, setCanal] = useState('');
  const [pagos, setPagos] = useState<PagoFactura[]>([]);
  const [otros, setOtros] = useState(0);
  const [otrosConcepto, setOtrosConcepto] = useState('');
  const [facturaElectronica, setFacturaElectronica] = useState(false);
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const escaner = useRef<HTMLInputElement>(null);

  // Asesor y canal se recuerdan en este equipo: quien vende no los elige en cada factura.
  useEffect(() => {
    if (!companyId) return;
    setAsesorId(recordar(`pos:${companyId}:asesor`));
  }, [companyId]);
  useEffect(() => {
    if (!companyId || !config) return;
    setCanal(recordar(`pos:${companyId}:canal`) || config.canalPorDefecto || config.canales[0] || '');
  }, [companyId, config]);

  const resultados = useMemo(() => buscarVariantes(variantes, busqueda), [variantes, busqueda]);

  const subtotal = carrito.reduce((s, l) => s + l.variante.precio * l.cantidad, 0);
  const descuento = carrito.reduce((s, l) => s + l.descuento, 0);
  const total = subtotal - descuento + otros;
  const pagado = pagos.reduce((s, p) => s + p.valor, 0);
  const efectivo = pagos.filter((p) => p.forma.toLowerCase() === 'efectivo').reduce((s, p) => s + p.valor, 0);
  const falta = Math.max(0, total - pagado);
  const cambio = Math.max(0, pagado - total);
  const cambioInvalido = cambio > efectivo;
  const listo = carrito.length > 0 && falta === 0 && !cambioInvalido && !guardando;

  const agregar = (v: Variante) => {
    const enCarrito = carrito.find((l) => l.variante.id === v.id)?.cantidad ?? 0;
    if (!v.activo) { toast({ title: 'Prenda inactiva', description: descripcionVariante(v), variant: 'destructive' }); return; }
    if (v.stock <= enCarrito) {
      toast({ title: 'Sin unidades disponibles', description: `${descripcionVariante(v)} — quedan ${v.stock}`, variant: 'destructive' });
      return;
    }
    setCarrito((c) => enCarrito
      ? c.map((l) => (l.variante.id === v.id ? { ...l, cantidad: l.cantidad + 1 } : l))
      : [...c, { variante: v, cantidad: 1, descuento: 0 }]);
    setBusqueda('');
    escaner.current?.focus();
  };

  const alEscanear = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') setBusqueda('');
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (resultados.length === 1) agregar(resultados[0]);
    else if (resultados.length === 0 && busqueda.trim()) {
      toast({ title: 'No encontrado', description: `No hay ninguna prenda con "${busqueda.trim()}"`, variant: 'destructive' });
    }
  };

  const cambiarCantidad = (id: string, delta: number) => setCarrito((c) => c.flatMap((l) => {
    if (l.variante.id !== id) return [l];
    const cantidad = l.cantidad + delta;
    if (cantidad <= 0) return [];
    if (cantidad > l.variante.stock) {
      toast({ title: 'Sin más unidades', description: `Quedan ${l.variante.stock}`, variant: 'destructive' });
      return [l];
    }
    return [{ ...l, cantidad, descuento: Math.min(l.descuento, l.variante.precio * cantidad) }];
  }));

  const agregarPago = (forma: string) => {
    if (pagos.length >= 4) return;
    const usaCuenta = config?.formasConCuenta.includes(forma);
    setPagos((p) => [...p, { forma, cuenta: usaCuenta ? (config?.cuentas[0] ?? null) : null, valor: Math.max(falta, 0) }]);
  };

  const completarCliente = async () => {
    if (!companyId) return;
    const texto = cliente.identificacion || cliente.telefono;
    const encontrado = await buscarCliente(companyId, texto);
    if (encontrado) {
      setCliente((c) => ({ ...encontrado, identificacion: c.identificacion || encontrado.identificacion, telefono: encontrado.telefono || c.telefono }));
      setClienteEncontrado(true);
    }
  };

  const limpiar = () => {
    setCarrito([]); setCliente(CLIENTE_VACIO); setClienteEncontrado(false); setMasDatos(false);
    setPagos([]); setOtros(0); setOtrosConcepto(''); setFacturaElectronica(false); setNota('');
    escaner.current?.focus();
  };

  const facturar = async () => {
    if (!listo || !companyId || !config) return;
    setGuardando(true);
    try {
      const r = await registrarFactura(companyId, {
        lineas: carrito.map((l) => ({ variantId: l.variante.id, cantidad: l.cantidad, descuento: l.descuento })),
        pagos, asesorId: asesorId || null, canal: canal || null, cliente,
        otrosCobros: otros, otrosCobrosConcepto: otrosConcepto, facturaElectronica, nota,
      });
      imprimirTiquete(htmlTiquete(config, {
        numero: r.numero,
        fecha: new Date().toISOString(),
        cliente,
        lineas: carrito.map((l) => ({
          descripcion: descripcionVariante(l.variante), codigo: l.variante.codigo,
          cantidad: l.cantidad, precio: l.variante.precio, descuento: l.descuento,
        })),
        subtotal, descuento, otrosCobros: otros, otrosCobrosConcepto: otrosConcepto, total: r.total,
        pagos, cambio: r.cambio,
        asesor: asesores.find((a) => a.id === asesorId)?.nombre ?? null,
        canal,
      }));
      toast({
        title: `Factura ${numeroFactura(config, r.numero)} registrada`,
        description: r.cambio > 0 ? `Cambio: ${pesos(r.cambio)}` : `Total ${pesos(r.total)}`,
      });
      limpiar();
      qc.invalidateQueries({ queryKey: ['variantes', companyId] });
      qc.invalidateQueries({ queryKey: ['facturas', companyId] });
      qc.invalidateQueries({ queryKey: ['sales', companyId] });
      qc.invalidateQueries({ queryKey: ['metricas-ventas', companyId] });
    } catch (e) {
      toast({ title: 'No se pudo facturar', description: (e as Error).message, variant: 'destructive' });
      qc.invalidateQueries({ queryKey: ['variantes', companyId] });
    } finally {
      setGuardando(false);
    }
  };

  // Ctrl+Enter factura desde cualquier campo.
  useEffect(() => {
    const atajo = (e: KeyboardEvent) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); facturar(); } };
    window.addEventListener('keydown', atajo);
    return () => window.removeEventListener('keydown', atajo);
  });

  const configIncompleta = config && !config.nombre;

  return (
    <div className="min-h-screen bg-background">
      <CommandCenterNav />
      <main className="max-w-7xl mx-auto px-4 py-6 md:py-8">
        <header className="flex items-end justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-foreground">Facturar</h1>
            <p className="text-sm text-muted-foreground mt-1">Escanea o busca la prenda. Ctrl + Enter factura e imprime.</p>
          </div>
          <Button asChild variant="outline" size="sm"><Link to="/facturas">Ver facturas</Link></Button>
        </header>

        {configIncompleta && (
          <div className="mb-5 rounded-xl border border-border bg-card px-4 py-3 text-sm flex items-center justify-between gap-3">
            <span>Falta configurar los datos del tiquete (nombre, NIT, formas de pago).</span>
            {isAdmin && <Button asChild size="sm" variant="outline"><Link to="/facturas?configurar=1"><Settings2 className="w-4 h-4 mr-1" />Configurar</Link></Button>}
          </div>
        )}

        <div className="grid lg:grid-cols-[1fr_380px] gap-6 items-start">
          {/* ── Prendas ─────────────────────────────────────────── */}
          <section className="space-y-4">
            <div className="relative">
              <ScanBarcode className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
              <Input
                ref={escaner}
                autoFocus
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                onKeyDown={alEscanear}
                placeholder={cargandoVariantes ? 'Cargando inventario…' : 'Código de barras, referencia o nombre'}
                className="h-14 pl-12 text-lg bg-card rounded-xl"
              />
              {busqueda && resultados.length > 0 && (
                <div className="absolute z-20 mt-2 w-full rounded-xl border border-border bg-card shadow-lg max-h-96 overflow-auto">
                  {resultados.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => agregar(v)}
                      className="w-full text-left px-4 py-3 hover:bg-muted flex items-center justify-between gap-3 border-b border-border last:border-0"
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">{descripcionVariante(v)}</div>
                        <div className="text-xs text-muted-foreground">{v.codigo}{v.referencia ? ` · ${v.referencia}` : ''}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-semibold tabular-nums">{pesos(v.precio)}</div>
                        <div className={`text-xs ${v.stock > 0 ? 'text-muted-foreground' : 'text-destructive'}`}>
                          {v.stock > 0 ? `${v.stock} disp.` : 'Agotado'}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-border bg-card">
              {carrito.length === 0 ? (
                <div className="py-16 text-center text-muted-foreground">
                  <Search className="w-8 h-8 mx-auto mb-3 opacity-40" />
                  <p>Todavía no hay prendas en esta factura.</p>
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {carrito.map((l) => (
                    <li key={l.variante.id} className="p-4 flex flex-wrap items-center gap-3">
                      <div className="flex-1 min-w-[180px]">
                        <div className="font-medium">{descripcionVariante(l.variante)}</div>
                        <div className="text-xs text-muted-foreground">{l.variante.codigo} · {pesos(l.variante.precio)} c/u · quedan {l.variante.stock}</div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => cambiarCantidad(l.variante.id, -1)}><Minus className="w-4 h-4" /></Button>
                        <span className="w-8 text-center tabular-nums font-medium">{l.cantidad}</span>
                        <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => cambiarCantidad(l.variante.id, 1)}><Plus className="w-4 h-4" /></Button>
                      </div>
                      <div className="w-32">
                        <Input
                          inputMode="numeric"
                          aria-label="Descuento"
                          placeholder="Descuento"
                          value={l.descuento ? l.descuento.toLocaleString('es-CO') : ''}
                          onChange={(e) => {
                            const d = Math.min(aNumero(e.target.value), l.variante.precio * l.cantidad);
                            setCarrito((c) => c.map((x) => (x.variante.id === l.variante.id ? { ...x, descuento: d } : x)));
                          }}
                          className="h-8 text-right"
                        />
                      </div>
                      <div className="w-28 text-right font-semibold tabular-nums">{pesos(l.variante.precio * l.cantidad - l.descuento)}</div>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground" onClick={() => setCarrito((c) => c.filter((x) => x.variante.id !== l.variante.id))}>
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Cliente */}
            <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-medium"><UserRound className="w-4 h-4" />Cliente <span className="text-muted-foreground font-normal">(opcional)</span>
                {clienteEncontrado && <span className="ml-auto text-xs rounded-full bg-muted px-2 py-0.5">Cliente recurrente</span>}
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <Input placeholder="Cédula / NIT" value={cliente.identificacion} onBlur={completarCliente}
                  onChange={(e) => setCliente({ ...cliente, identificacion: e.target.value })} />
                <Input placeholder="Celular" inputMode="tel" value={cliente.telefono} onBlur={completarCliente}
                  onChange={(e) => setCliente({ ...cliente, telefono: e.target.value })} />
                <Input placeholder="Nombre" value={cliente.nombre} onChange={(e) => setCliente({ ...cliente, nombre: e.target.value })} />
              </div>
              {masDatos ? (
                <div className="grid sm:grid-cols-3 gap-3">
                  <Input placeholder="Correo" type="email" value={cliente.correo} onChange={(e) => setCliente({ ...cliente, correo: e.target.value })} />
                  <Input placeholder="Dirección" value={cliente.direccion} onChange={(e) => setCliente({ ...cliente, direccion: e.target.value })} />
                  <Input placeholder="Barrio" value={cliente.barrio} onChange={(e) => setCliente({ ...cliente, barrio: e.target.value })} />
                </div>
              ) : (
                <button type="button" className="text-xs text-muted-foreground underline underline-offset-2" onClick={() => setMasDatos(true)}>
                  Agregar correo, dirección y barrio
                </button>
              )}
            </div>
          </section>

          {/* ── Cobro ───────────────────────────────────────────── */}
          <aside className="rounded-2xl border border-border bg-card p-5 space-y-5 lg:sticky lg:top-20">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Asesor</Label>
                <select
                  value={asesorId}
                  onChange={(e) => { setAsesorId(e.target.value); if (companyId) recordar(`pos:${companyId}:asesor`, e.target.value); }}
                  className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">Sin asesor</option>
                  {asesores.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Canal</Label>
                <select
                  value={canal}
                  onChange={(e) => { setCanal(e.target.value); if (companyId) recordar(`pos:${companyId}:canal`, e.target.value); }}
                  className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                >
                  {(config?.canales ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </div>

            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Venta bruta</span><span className="tabular-nums">{pesos(subtotal)}</span></div>
              {descuento > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Descuento</span><span className="tabular-nums">-{pesos(descuento)}</span></div>}
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Otros cobros</span>
                <div className="flex gap-2">
                  <Input placeholder="Envío…" value={otrosConcepto} onChange={(e) => setOtrosConcepto(e.target.value)} className="h-8 w-24 text-xs" />
                  <Input inputMode="numeric" placeholder="$0" value={otros ? otros.toLocaleString('es-CO') : ''} onChange={(e) => setOtros(aNumero(e.target.value))} className="h-8 w-28 text-right" />
                </div>
              </div>
              <div className="flex justify-between items-baseline pt-3 border-t border-border">
                <span className="font-medium">Total</span>
                <span className="text-3xl font-semibold tabular-nums tracking-tight">{pesos(total)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Forma de pago {pagos.length > 0 && `(${pagos.length} de 4)`}</Label>
              <div className="flex flex-wrap gap-2">
                {(config?.formasPago ?? []).map((f) => (
                  <Button key={f} type="button" size="sm" variant="outline" disabled={pagos.length >= 4 || carrito.length === 0} onClick={() => agregarPago(f)}>
                    {f}
                  </Button>
                ))}
              </div>
              {pagos.map((p, i) => (
                <div key={i} className="flex items-center gap-2 rounded-lg bg-muted/60 p-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{p.forma}</div>
                    {config?.formasConCuenta.includes(p.forma) && config.cuentas.length > 0 && (
                      <select
                        value={p.cuenta ?? ''}
                        onChange={(e) => setPagos((ps) => ps.map((x, j) => (j === i ? { ...x, cuenta: e.target.value } : x)))}
                        className="mt-1 w-full h-7 rounded border border-input bg-background px-2 text-xs"
                      >
                        {config.cuentas.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    )}
                  </div>
                  <Input
                    inputMode="numeric"
                    value={p.valor ? p.valor.toLocaleString('es-CO') : ''}
                    onChange={(e) => setPagos((ps) => ps.map((x, j) => (j === i ? { ...x, valor: aNumero(e.target.value) } : x)))}
                    className="h-9 w-32 text-right bg-background"
                  />
                  <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setPagos((ps) => ps.filter((_, j) => j !== i))}><X className="w-4 h-4" /></Button>
                </div>
              ))}
              {carrito.length > 0 && (
                <div className="text-sm pt-1">
                  {falta > 0 && <div className="flex justify-between text-destructive"><span>Falta</span><span className="tabular-nums font-medium">{pesos(falta)}</span></div>}
                  {cambio > 0 && !cambioInvalido && <div className="flex justify-between"><span>Cambio</span><span className="tabular-nums text-lg font-semibold">{pesos(cambio)}</span></div>}
                  {cambioInvalido && <div className="text-destructive">Lo pagado supera el total: solo el efectivo puede dar cambio.</div>}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={facturaElectronica} onCheckedChange={(v) => setFacturaElectronica(v === true)} />
                El cliente pide factura electrónica
              </label>
              <Input placeholder="Observación (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} />
            </div>

            <div className="space-y-2">
              <Button className="w-full h-12 text-base" disabled={!listo} onClick={facturar}>
                <Printer className="w-5 h-5 mr-2" />
                {guardando ? 'Facturando…' : 'Facturar e imprimir'}
              </Button>
              {carrito.length > 0 && (
                <Button variant="ghost" className="w-full" onClick={limpiar} disabled={guardando}>Cancelar factura</Button>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
