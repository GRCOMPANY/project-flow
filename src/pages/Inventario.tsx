import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Search, PackagePlus, ClipboardCheck } from 'lucide-react';
import { CommandCenterNav } from '@/components/command-center/CommandCenterNav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useCompany } from '@/hooks/useCompany';
import { supabase } from '@/integrations/supabase/client';
import { useVariantes, descripcionVariante, type Variante } from '@/hooks/usePos';
import { pesos } from '@/lib/pos';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

type Filtro = 'todos' | 'disponibles' | 'agotados';

export default function Inventario() {
  const { toast } = useToast();
  const { isAdmin } = useAuth();
  const { companyId } = useCompany();
  const qc = useQueryClient();
  const { data: variantes = [], isLoading } = useVariantes();
  const [params] = useSearchParams();
  // ?filtro=agotados viene del Inicio ("agotadas que se siguen vendiendo").
  const [filtro, setFiltro] = useState<Filtro>(() => (['todos', 'disponibles', 'agotados'] as Filtro[]).includes(params.get('filtro') as Filtro) ? (params.get('filtro') as Filtro) : 'disponibles');
  const [texto, setTexto] = useState(() => params.get('buscar') ?? '');
  const [ajuste, setAjuste] = useState<{ v: Variante; tipo: 'ingreso' | 'conteo' } | null>(null);
  const [cantidad, setCantidad] = useState('');
  const [nota, setNota] = useState('');

  // Agrupa por referencia: una fila por prenda, con sus tallas/colores debajo.
  const grupos = useMemo(() => {
    const q = texto.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const filtradas = variantes.filter((v) => {
      if (!v.activo) return false;
      if (filtro === 'disponibles' && v.stock <= 0) return false;
      if (filtro === 'agotados' && v.stock > 0) return false;
      if (!q.length) return true;
      const hay = `${v.codigo} ${v.referencia ?? ''} ${v.nombre} ${v.talla ?? ''} ${v.color ?? ''}`.toLowerCase();
      return q.every((p) => hay.includes(p));
    });
    const m = new Map<string, Variante[]>();
    for (const v of filtradas) m.set(v.productId, [...(m.get(v.productId) ?? []), v]);
    return [...m.values()].slice(0, 200);
  }, [variantes, texto, filtro]);

  const totalUnidades = variantes.reduce((s, v) => s + (v.activo ? Math.max(v.stock, 0) : 0), 0);
  const totalValor = variantes.reduce((s, v) => s + (v.activo ? Math.max(v.stock, 0) * v.precio : 0), 0);

  const guardarAjuste = async () => {
    if (!ajuste) return;
    const n = Number(cantidad);
    if (!Number.isInteger(n) || n < 0 || (ajuste.tipo === 'ingreso' && n === 0)) {
      toast({ title: 'Cantidad inválida', variant: 'destructive' });
      return;
    }
    const { error } = await db.rpc('ajustar_inventario', {
      p_variant_id: ajuste.v.id, p_tipo: ajuste.tipo, p_cantidad: n, p_nota: nota || null,
    });
    if (error) { toast({ title: 'No se pudo ajustar', description: error.message, variant: 'destructive' }); return; }
    toast({ title: ajuste.tipo === 'ingreso' ? `Ingresaron ${n} unidades` : `Stock fijado en ${n}` });
    setAjuste(null); setCantidad(''); setNota('');
    qc.invalidateQueries({ queryKey: ['variantes', companyId] });
  };

  return (
    <div className="min-h-screen bg-background">
      <CommandCenterNav />
      <main className="max-w-7xl mx-auto px-4 py-6 md:py-8 space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">Inventario</h1>
            <p className="text-sm text-muted-foreground mt-1">Stock en tiempo real por referencia, talla y color. Lo mismo para todos los que venden.</p>
          </div>
          <div className="flex gap-6 text-right">
            <div><div className="text-xs text-muted-foreground">Unidades</div><div className="text-xl font-semibold tabular-nums">{totalUnidades.toLocaleString('es-CO')}</div></div>
            <div><div className="text-xs text-muted-foreground">Valor a precio de venta</div><div className="text-xl font-semibold tabular-nums">{pesos(totalValor)}</div></div>
          </div>
        </header>

        <div className="flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input autoFocus placeholder="Código, referencia, nombre, talla o color" value={texto} onChange={(e) => setTexto(e.target.value)} className="pl-9 h-11 bg-card" />
          </div>
          <div className="flex rounded-lg border border-border bg-card p-1">
            {(['disponibles', 'agotados', 'todos'] as Filtro[]).map((f) => (
              <button key={f} type="button" onClick={() => setFiltro(f)}
                className={`px-3 py-1.5 text-sm rounded-md capitalize ${filtro === f ? 'bg-foreground text-background' : 'text-muted-foreground'}`}>
                {f}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div className="p-10 text-center text-muted-foreground">Cargando inventario…</div>
        ) : grupos.length === 0 ? (
          <div className="p-10 text-center text-muted-foreground rounded-2xl border border-border bg-card">No hay prendas con ese filtro.</div>
        ) : (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
            {grupos.map((vs) => (
              <div key={vs[0].productId} className="rounded-2xl border border-border bg-card p-4">
                <div className="flex justify-between gap-3 mb-3">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{vs[0].nombre}</div>
                    {vs[0].referencia && <div className="text-xs text-muted-foreground">{vs[0].referencia}</div>}
                  </div>
                  <div className="text-sm font-semibold tabular-nums">{pesos(vs[0].precio)}</div>
                </div>
                <ul className="space-y-1.5">
                  {vs.map((v) => (
                    <li key={v.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="text-muted-foreground truncate">{[v.talla && `T. ${v.talla}`, v.color].filter(Boolean).join(' · ') || v.codigo}</span>
                      <span className="flex items-center gap-1">
                        <span className={`tabular-nums font-medium px-2 py-0.5 rounded-md ${v.stock > 0 ? 'bg-muted' : 'bg-destructive/10 text-destructive'}`}>{v.stock}</span>
                        {isAdmin && (
                          <>
                            <Button size="icon" variant="ghost" className="h-7 w-7" title="Ingreso de mercancía" onClick={() => setAjuste({ v, tipo: 'ingreso' })}><PackagePlus className="w-3.5 h-3.5" /></Button>
                            <Button size="icon" variant="ghost" className="h-7 w-7" title="Conteo físico" onClick={() => setAjuste({ v, tipo: 'conteo' })}><ClipboardCheck className="w-3.5 h-3.5" /></Button>
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </main>

      <Dialog open={!!ajuste} onOpenChange={(o) => !o && setAjuste(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>{ajuste?.tipo === 'ingreso' ? 'Ingreso de mercancía' : 'Conteo físico'}</DialogTitle></DialogHeader>
          {ajuste && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{descripcionVariante(ajuste.v)} · hoy hay {ajuste.v.stock}</p>
              <div className="space-y-1">
                <Label className="text-xs">{ajuste.tipo === 'ingreso' ? 'Unidades que entran' : 'Unidades contadas'}</Label>
                <Input autoFocus inputMode="numeric" value={cantidad} onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ''))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Nota (opcional)</Label>
                <Input value={nota} onChange={(e) => setNota(e.target.value)} placeholder={ajuste.tipo === 'ingreso' ? 'Proveedor, lote…' : 'Motivo de la diferencia'} />
              </div>
              <p className="text-xs text-muted-foreground">Queda registrado en el historial del inventario con tu usuario y la hora.</p>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAjuste(null)}>Cancelar</Button>
            <Button onClick={guardarAjuste}>Guardar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
