import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Printer, Search, Settings2, Receipt } from 'lucide-react';
import { CommandCenterNav } from '@/components/command-center/CommandCenterNav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useCompany } from '@/hooks/useCompany';
import { supabase } from '@/integrations/supabase/client';
import { fetchAll } from '@/lib/fetchAll';
import { FiltroPeriodo, periodoDeAtajo, limitesServidor, etiquetaPeriodo, hoyBogota, atajoDeUrl, type AtajoPeriodo, type Periodo } from '@/components/FiltroPeriodo';
import { usePosConfig, cargarTiquete } from '@/hooks/usePos';
import { htmlTiquete, imprimirTiquete, numeroFactura, pesos, POS_CONFIG_VACIA, type PagoFactura, type PosConfig, type DatosTiquete } from '@/lib/pos';

// Factura de ejemplo para la vista previa del tiquete (no se guarda).
const TIQUETE_EJEMPLO: DatosTiquete = {
  numero: 1234, fecha: new Date().toISOString(),
  cliente: { nombre: 'Cliente de ejemplo', identificacion: '1000000000', telefono: '3000000000' },
  lineas: [
    { descripcion: 'Vestido de ejemplo · T. S · Negro', codigo: '1000000000001', cantidad: 1, precio: 189000, descuento: 0 },
    { descripcion: 'Blusa de ejemplo · T. M · Crema', codigo: '1000000000002', cantidad: 2, precio: 50000, descuento: 10000 },
  ],
  subtotal: 289000, descuento: 10000, otrosCobros: 8000, otrosCobrosConcepto: 'Envío', total: 287000,
  pagos: [{ forma: 'Efectivo', valor: 100000 }, { forma: 'Transferencia', cuenta: 'Cuenta 1', valor: 200000 }],
  cambio: 13000, asesor: 'Asesor', canal: 'Punto venta',
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface FilaFactura {
  id: string;
  numero: number;
  fecha: string;
  cliente: string | null;
  asesor: string | null;
  canal: string | null;
  pagos: PagoFactura[];
  total: number;
  cambio: number;
  estado: string;
  facturaElectronica: boolean;
}

export default function Facturas() {
  const { toast } = useToast();
  const { isAdmin } = useAuth();
  const { companyId } = useCompany();
  const { config, guardar } = usePosConfig();
  const [params, setParams] = useSearchParams();
  const [atajo, setAtajo] = useState<AtajoPeriodo>(() => atajoDeUrl(params.get('periodo'), 'hoy'));
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDeAtajo(atajoDeUrl(params.get('periodo'), 'hoy')));
  const [numero, setNumero] = useState('');
  const [configAbierta, setConfigAbierta] = useState(params.get('configurar') === '1');

  const { data: facturas = [], isLoading } = useQuery({
    queryKey: ['facturas', companyId, periodo.desde, periodo.hasta, numero],
    enabled: !!companyId,
    staleTime: 30_000,
    queryFn: async (): Promise<FilaFactura[]> => {
      // Por número busca en todo el historial; si no, trae todas las del periodo (en páginas, sin tope de 1.000).
      const n = Number(numero.replace(/\D/g, ''));
      const { desde, hasta } = limitesServidor(periodo);
      const { data, error } = await fetchAll(() => {
        let q = db.from('invoices')
          .select('id, numero, fecha, cliente_nombre, canal, forma_pago, pagos, total, cambio, estado, factura_electronica, seller:sellers(name)')
          .eq('company_id', companyId);
        q = n ? q.eq('numero', n) : q.gte('fecha', desde).lt('fecha', hasta);
        return q.order('numero', { ascending: false }).order('id', { ascending: true });
      });
      if (error) throw error;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (data ?? []).map((f: any) => ({
        id: f.id,
        numero: Number(f.numero),
        fecha: f.fecha,
        cliente: f.cliente_nombre,
        asesor: f.seller?.name ?? null,
        canal: f.canal,
        pagos: Array.isArray(f.pagos) && f.pagos.length
          ? f.pagos.map((p: PagoFactura) => ({ ...p, valor: Number(p.valor) || 0 }))
          : f.forma_pago ? [{ forma: f.forma_pago, valor: Number(f.total) || 0 }] : [],
        total: Number(f.total) || 0,
        cambio: Number(f.cambio) || 0,
        estado: f.estado,
        facturaElectronica: !!f.factura_electronica,
      }));
    },
  });

  // Cuadre del día: lo que debe haber por forma de pago y cuenta (el cambio sale del efectivo).
  const cuadre = useMemo(() => {
    const m = new Map<string, number>();
    let total = 0;
    for (const f of facturas) {
      if (f.estado === 'anulada') continue;
      total += f.total;
      for (const p of f.pagos) {
        const k = p.cuenta ? `${p.forma} · ${p.cuenta}` : p.forma;
        m.set(k, (m.get(k) ?? 0) + p.valor);
      }
      if (f.cambio > 0) m.set('Efectivo', (m.get('Efectivo') ?? 0) - f.cambio);
    }
    return { total, filas: [...m.entries()].sort((a, b) => b[1] - a[1]) };
  }, [facturas]);

  const reimprimir = async (id: string) => {
    if (!config) return;
    const t = await cargarTiquete(id);
    if (!t) { toast({ title: 'No se encontró la factura', variant: 'destructive' }); return; }
    imprimirTiquete(htmlTiquete(config, t));
  };

  // Un solo día: solo la hora. Varios días: fecha y hora.
  const hora = (iso: string) => new Date(iso).toLocaleString('es-CO', {
    timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit',
    ...(periodo.desde !== periodo.hasta || numero ? { day: 'numeric', month: 'short' } : {}),
  });
  const validas = facturas.filter((f) => f.estado !== 'anulada');

  return (
    <div className="min-h-screen bg-background">
      <CommandCenterNav />
      <main className="max-w-7xl mx-auto px-4 py-5 md:px-8 md:py-8 space-y-4 md:space-y-6">
        <header className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl md:text-2xl font-semibold tracking-tight">Facturas</h1>
            <p className="text-sm text-muted-foreground hidden sm:block">Por día o por periodo, buscar por número y reimprimir.</p>
          </div>
          <div className="flex gap-2 shrink-0">
            {isAdmin && <Button variant="outline" size="sm" onClick={() => setConfigAbierta(true)} title="Tiquete y pagos"><Settings2 className="w-4 h-4 sm:mr-1" /><span className="hidden sm:inline">Tiquete y pagos</span></Button>}
            <Button asChild size="sm"><Link to="/facturar"><Receipt className="w-4 h-4 mr-1" />Facturar</Link></Button>
          </div>
        </header>

        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 sm:gap-3">
          <FiltroPeriodo atajo={atajo} periodo={periodo} onChange={(a, p) => { setAtajo(a); setPeriodo(p); setNumero(''); }} />
          <div className="relative w-full sm:w-auto">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input placeholder="Buscar por número" inputMode="numeric" value={numero} onChange={(e) => setNumero(e.target.value)} className="w-full sm:w-52 pl-9 bg-card" />
          </div>
        </div>

        <div className="grid md:grid-cols-[1fr_320px] gap-4 md:gap-6 items-start">
          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            {isLoading ? (
              <div className="p-10 text-center text-muted-foreground">Cargando…</div>
            ) : facturas.length === 0 ? (
              <div className="p-10 text-center text-muted-foreground">No hay facturas {numero ? 'con ese número' : 'en este periodo'}.</div>
            ) : (<>
              {/* Celular: lista */}
              <ul className="md:hidden divide-y divide-border">
                {facturas.map((f) => (
                  <li key={f.id} className={`flex items-center gap-3 px-4 py-3 ${f.estado === 'anulada' ? 'opacity-50' : ''}`}>
                    <div className="flex-1 min-w-0">
                      <p className={`font-medium tabular-nums text-sm ${f.estado === 'anulada' ? 'line-through' : ''}`}>
                        {config ? numeroFactura(config, f.numero) : f.numero}
                        {f.facturaElectronica && <span className="ml-2 text-[10px] rounded bg-muted px-1.5 py-0.5">FE</span>}
                        {f.estado === 'anulada' && <span className="ml-2 text-[10px] rounded bg-red-50 text-red-700 px-1.5 py-0.5">Anulada</span>}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {[hora(f.fecha), f.cliente, f.asesor, f.pagos.map((p) => p.forma).join(' + ')].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <span className="font-semibold tabular-nums text-sm shrink-0">{pesos(f.total)}</span>
                    <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0" title="Reimprimir" onClick={() => reimprimir(f.id)}>
                      <Printer className="w-4 h-4" />
                    </Button>
                  </li>
                ))}
              </ul>
              {/* Computador: tabla */}
              <table className="hidden md:table w-full text-sm">
                <thead className="text-xs text-muted-foreground border-b border-border">
                  <tr>
                    <th className="text-left font-medium px-4 py-3">Número</th>
                    <th className="text-left font-medium px-2 py-3 hidden sm:table-cell">Fecha</th>
                    <th className="text-left font-medium px-2 py-3">Cliente</th>
                    <th className="text-left font-medium px-2 py-3 hidden lg:table-cell">Asesor</th>
                    <th className="text-left font-medium px-2 py-3 hidden md:table-cell">Pago</th>
                    <th className="text-right font-medium px-2 py-3">Total</th>
                    <th className="px-2 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {facturas.map((f) => (
                    <tr key={f.id} className={f.estado === 'anulada' ? 'opacity-50 line-through' : ''}>
                      <td className="px-4 py-3 font-medium tabular-nums whitespace-nowrap">
                        {config ? numeroFactura(config, f.numero) : f.numero}
                        {f.facturaElectronica && <span className="ml-2 text-[10px] rounded bg-muted px-1.5 py-0.5 no-underline">FE</span>}
                      </td>
                      <td className="px-2 py-3 text-muted-foreground hidden sm:table-cell">{hora(f.fecha)}</td>
                      <td className="px-2 py-3 truncate max-w-[160px]">{f.cliente || <span className="text-muted-foreground">—</span>}</td>
                      <td className="px-2 py-3 text-muted-foreground hidden lg:table-cell">{f.asesor ?? '—'}</td>
                      <td className="px-2 py-3 text-muted-foreground hidden md:table-cell">{f.pagos.map((p) => p.forma).join(' + ')}</td>
                      <td className="px-2 py-3 text-right font-semibold tabular-nums">{pesos(f.total)}</td>
                      <td className="px-2 py-3 text-right">
                        <Button size="icon" variant="ghost" className="h-8 w-8" title="Reimprimir" onClick={() => reimprimir(f.id)}>
                          <Printer className="w-4 h-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>)}
          </div>

          {!numero && (
            <aside className="order-first md:order-none rounded-2xl border border-border bg-card p-4 md:p-5 space-y-4">
              <div>
                <div className="text-xs text-muted-foreground">Vendido {periodo.desde === periodo.hasta && periodo.hasta === hoyBogota() ? 'hoy' : etiquetaPeriodo(periodo)}</div>
                <div className="text-3xl font-semibold tabular-nums tracking-tight">{pesos(cuadre.total)}</div>
                <div className="text-xs text-muted-foreground">{validas.length} factura{validas.length === 1 ? '' : 's'}</div>
              </div>
              <div className="border-t border-border pt-4 space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Debe haber por forma de pago</div>
                {cuadre.filas.length === 0 && <div className="text-sm text-muted-foreground">—</div>}
                {cuadre.filas.map(([k, v]) => (
                  <div key={k} className="flex justify-between text-sm"><span>{k}</span><span className="tabular-nums font-medium">{pesos(v)}</span></div>
                ))}
              </div>
            </aside>
          )}
        </div>
      </main>

      {isAdmin && (
        <ConfigTiquete
          abierta={configAbierta}
          inicial={config ?? POS_CONFIG_VACIA}
          onCerrar={() => { setConfigAbierta(false); if (params.get('configurar')) { params.delete('configurar'); setParams(params, { replace: true }); } }}
          onGuardar={async (c) => {
            try { await guardar(c); toast({ title: 'Configuración guardada' }); setConfigAbierta(false); }
            catch (e) { toast({ title: 'No se pudo guardar', description: (e as Error).message, variant: 'destructive' }); }
          }}
        />
      )}
    </div>
  );
}

function ConfigTiquete({ abierta, inicial, onCerrar, onGuardar }: {
  abierta: boolean; inicial: PosConfig; onCerrar: () => void; onGuardar: (c: PosConfig) => Promise<void>;
}) {
  const [c, setC] = useState<PosConfig>(inicial);
  useEffect(() => { if (abierta) setC(inicial); }, [abierta, inicial]);
  const lista = (v: string[]) => v.join('\n');
  const deLista = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
  const campo = (k: keyof PosConfig, label: string, ph = '') => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input value={String(c[k] ?? '')} placeholder={ph} onChange={(e) => setC({ ...c, [k]: e.target.value })} />
    </div>
  );

  return (
    <Dialog open={abierta} onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Tiquete y formas de pago</DialogTitle></DialogHeader>
        <div className="grid lg:grid-cols-[1fr_320px] gap-6">
        <div className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          {campo('nombre', 'Nombre en el tiquete', 'Mi tienda')}
          {campo('nit', 'NIT')}
          {campo('regimen', 'Régimen', 'No responsable de IVA')}
          {campo('contribuyente', 'Línea adicional', 'No somos grandes contribuyentes')}
          {campo('correo', 'Correo')}
          {campo('telefono', 'Teléfono')}
          {campo('web', 'Página web')}
          {campo('prefijo', 'Prefijo de factura', 'EBMA')}
          {campo('tituloTiquete', 'Título del tiquete', 'Tiquete de venta')}
          <div className="space-y-1">
            <Label className="text-xs">Ancho del papel</Label>
            <select value={c.anchoPapel} onChange={(e) => setC({ ...c, anchoPapel: Number(e.target.value) === 58 ? 58 : 80 })}
              className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm">
              <option value={80}>80 mm</option>
              <option value={58}>58 mm</option>
            </select>
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Mensajes al final del tiquete (uno por línea)</Label>
          <Textarea rows={4} value={c.pie} onChange={(e) => setC({ ...c, pie: e.target.value })} />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Formas de pago (una por línea)</Label>
            <Textarea rows={6} value={lista(c.formasPago)} onChange={(e) => setC({ ...c, formasPago: deLista(e.target.value) })} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Formas que piden cuenta bancaria</Label>
            <Textarea rows={6} value={lista(c.formasConCuenta)} onChange={(e) => setC({ ...c, formasConCuenta: deLista(e.target.value) })} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Cuentas bancarias</Label>
            <Textarea rows={5} value={lista(c.cuentas)} onChange={(e) => setC({ ...c, cuentas: deLista(e.target.value) })} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Canales de venta</Label>
            <Textarea rows={5} value={lista(c.canales)} onChange={(e) => setC({ ...c, canales: deLista(e.target.value) })} />
          </div>
        </div>
        {campo('canalPorDefecto', 'Canal por defecto', 'Punto venta')}
        </div>
        <div className="space-y-2">
          <Label className="text-xs">Vista previa (factura de ejemplo)</Label>
          <div className="rounded-xl border border-border bg-muted/40 p-3 flex justify-center">
            <iframe title="Vista previa del tiquete" srcDoc={htmlTiquete(c, TIQUETE_EJEMPLO)}
              className="bg-white shadow-sm" style={{ width: c.anchoPapel === 58 ? 250 : 335, height: 620, border: 0 }} />
          </div>
        </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button onClick={() => onGuardar(c)}>Guardar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
