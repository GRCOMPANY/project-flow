import { useState } from 'react';
import { Plus, Store } from 'lucide-react';
import { useClientes, CLIENTE_TIPO_LABELS, ClienteInput } from '@/hooks/useClientes';
import { useAuth } from '@/contexts/AuthContext';
import { CommandCenterNav } from '@/components/command-center/CommandCenterNav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Cliente, ClienteTipo } from '@/types';
import { ClienteCard } from '@/components/clientes/ClienteCard';
import { ClienteDetailSheet } from '@/components/clientes/ClienteDetailSheet';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-CO')}`;

const VACIO: ClienteInput = { nombre: '', tipo: 'mayorista', contacto: '', documento: '', ciudad: '', notas: '', activo: true };

/** Mayoristas y revendedores: clientes que compran para revender. */
const Clientes = () => {
  const { isAdmin } = useAuth();
  const { clientes, loading, addCliente, updateCliente } = useClientes();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Cliente | null>(null);
  const [detalle, setDetalle] = useState<Cliente | null>(null);
  const [form, setForm] = useState<ClienteInput>(VACIO);
  const set = <K extends keyof ClienteInput>(k: K, v: ClienteInput[K]) => setForm(f => ({ ...f, [k]: v }));

  const openForm = (c: Cliente | null) => {
    setEditing(c);
    setForm(c ? {
      nombre: c.nombre, tipo: c.tipo, contacto: c.contacto ?? '', documento: c.documento ?? '',
      ciudad: c.ciudad ?? '', notas: c.notas ?? '', activo: c.activo,
    } : VACIO);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.nombre.trim()) return;
    const data: ClienteInput = {
      ...form,
      nombre: form.nombre.trim(),
      contacto: form.contacto?.trim() || undefined,
      documento: form.documento?.trim() || undefined,
      ciudad: form.ciudad?.trim() || undefined,
      notas: form.notas?.trim() || undefined,
    };
    const ok = editing ? await updateCliente(editing.id, data) : await addCliente(data);
    if (ok) setFormOpen(false);
  };

  const activos = clientes.filter(c => c.activo).sort((a, b) => b.porCobrar - a.porCobrar || b.comprado - a.comprado);
  const inactivos = clientes.filter(c => !c.activo);
  const totalComprado = clientes.reduce((s, c) => s + c.comprado, 0);
  const totalPorCobrar = clientes.reduce((s, c) => s + c.porCobrar, 0);

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <CommandCenterNav />
        <div className="flex items-center justify-center py-20">
          <div className="animate-pulse text-muted-foreground">Cargando...</div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <CommandCenterNav />

      <div className="container max-w-4xl mx-auto px-4 py-6">
        <header className="flex items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="text-3xl font-bold text-foreground">Mayoristas</h1>
            <p className="text-muted-foreground text-sm">Clientes que te compran para revender: cuánto compran y cuánto deben</p>
          </div>
          {isAdmin && (
            <Button onClick={() => openForm(null)} className="gap-2 shrink-0">
              <Plus className="w-4 h-4" /> Nuevo
            </Button>
          )}
        </header>

        {clientes.length > 0 && (
          <div className="grid grid-cols-3 gap-3 mb-6">
            <div className="bg-card border rounded-lg p-3">
              <p className="text-xs text-muted-foreground">Activos</p>
              <p className="text-xl font-bold">{activos.length}</p>
            </div>
            <div className="bg-card border rounded-lg p-3">
              <p className="text-xs text-muted-foreground">Total comprado</p>
              <p className="text-xl font-bold">{pesos(totalComprado)}</p>
            </div>
            <div className={`bg-card border rounded-lg p-3 ${totalPorCobrar > 0 ? 'border-amber-500/50' : ''}`}>
              <p className="text-xs text-muted-foreground">Por cobrar</p>
              <p className={`text-xl font-bold ${totalPorCobrar > 0 ? 'text-amber-600' : ''}`}>{pesos(totalPorCobrar)}</p>
            </div>
          </div>
        )}

        <div className="grid gap-4">
          {activos.map(c => (
            <ClienteCard key={c.id} cliente={c} isAdmin={isAdmin}
              onEdit={() => openForm(c)}
              onDelete={() => updateCliente(c.id, { activo: false })}
              onViewDetail={() => setDetalle(c)} />
          ))}
        </div>

        {inactivos.length > 0 && (
          <div className="mt-8 opacity-60 grid gap-4">
            <h2 className="text-sm font-medium text-muted-foreground">Inactivos ({inactivos.length})</h2>
            {inactivos.map(c => (
              <ClienteCard key={c.id} cliente={c} isAdmin={isAdmin}
                onEdit={() => openForm(c)}
                onDelete={() => updateCliente(c.id, { activo: true })}
                onViewDetail={() => setDetalle(c)} />
            ))}
          </div>
        )}

        {clientes.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Store className="w-10 h-10 text-muted-foreground mb-4" />
            <h3 className="text-xl mb-2">Sin mayoristas aún</h3>
            <p className="text-muted-foreground mb-6 max-w-sm text-sm">
              Registra a quienes te compran al por mayor para llevar su historial y lo que te deben.
            </p>
            {isAdmin && <Button onClick={() => openForm(null)}>+ Agregar mayorista</Button>}
          </div>
        )}
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar cliente' : 'Nuevo mayorista'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="nombre">Nombre *</Label>
              <Input id="nombre" value={form.nombre} onChange={(e) => set('nombre', e.target.value)} required />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Tipo</Label>
                <Select value={form.tipo} onValueChange={(v) => set('tipo', v as ClienteTipo)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(CLIENTE_TIPO_LABELS) as ClienteTipo[]).map(t => (
                      <SelectItem key={t} value={t}>{CLIENTE_TIPO_LABELS[t]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="documento">Cédula / NIT</Label>
                <Input id="documento" value={form.documento} onChange={(e) => set('documento', e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="contacto">Contacto</Label>
                <Input id="contacto" value={form.contacto} onChange={(e) => set('contacto', e.target.value)} placeholder="Teléfono o WhatsApp" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ciudad">Ciudad</Label>
                <Input id="ciudad" value={form.ciudad} onChange={(e) => set('ciudad', e.target.value)} />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="notas">Notas</Label>
              <Textarea id="notas" value={form.notas} onChange={(e) => set('notas', e.target.value)} rows={2} />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={!form.nombre.trim()}>{editing ? 'Guardar' : 'Crear'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ClienteDetailSheet cliente={detalle} open={!!detalle} onOpenChange={(o) => !o && setDetalle(null)} />
    </div>
  );
};

export default Clientes;
