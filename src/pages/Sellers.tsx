import { useState } from 'react';
import { Plus, Users, Edit2, Phone } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';
import { useSellers, SELLER_ROLE_LABELS } from '@/hooks/useSellers';
import { useAuth } from '@/contexts/AuthContext';
import { CommandCenterNav } from '@/components/command-center/CommandCenterNav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Seller, SellerStatus, SellerRole } from '@/types';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-CO')}`;
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Equipo de ventas: personas que venden a nombre de la empresa. */
const Sellers = () => {
  const { isAdmin } = useAuth();
  const { sellers, loading, addSeller, updateSeller } = useSellers();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Seller | null>(null);

  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [role, setRole] = useState<SellerRole>('asesor');
  const [status, setStatus] = useState<SellerStatus>('activo');
  const [commission, setCommission] = useState(0);
  const [notes, setNotes] = useState('');

  const openForm = (s: Seller | null) => {
    setEditing(s);
    setName(s?.name ?? '');
    setContact(s?.contact ?? '');
    setRole(s?.type === 'interno' ? 'interno' : 'asesor');
    setStatus(s?.status ?? 'activo');
    setCommission(s?.commission ?? 0);
    setNotes(s?.notes ?? '');
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const data = {
      name: name.trim(),
      contact: contact.trim() || undefined,
      type: role,
      status,
      commission: Math.max(0, Math.min(100, commission || 0)),
      notes: notes.trim() || undefined,
    };
    const ok = editing ? await updateSeller(editing.id, data) : await addSeller(data);
    if (ok) setFormOpen(false);
  };

  const activos = sellers.filter(s => s.status === 'activo').sort((a, b) => (b.ventasMes ?? 0) - (a.ventasMes ?? 0));
  const inactivos = sellers.filter(s => s.status !== 'activo');
  const totalMes = sellers.reduce((sum, s) => sum + (s.ventasMes ?? 0), 0);
  const unidadesMes = sellers.reduce((sum, s) => sum + (s.unidadesMes ?? 0), 0);
  const mes = MESES[Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', month: 'numeric' }).format(new Date())) - 1];

  const Fila = ({ s, puesto }: { s: Seller; puesto?: number }) => {
    const participacion = totalMes > 0 ? ((s.ventasMes ?? 0) / totalMes) * 100 : 0;
    const comision = (s.commission ?? 0) > 0 ? ((s.ventasMes ?? 0) * (s.commission ?? 0)) / 100 : 0;
    return (
      <Card>
        <CardContent className="p-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0 font-bold text-primary">
              {puesto ?? <Users className="w-5 h-5" />}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-semibold truncate">{s.name}</h3>
                <Badge variant="outline">{SELLER_ROLE_LABELS[(s.type as SellerRole) ?? 'asesor'] ?? 'Asesor'}</Badge>
                {s.status !== 'activo' && <Badge variant="secondary">inactivo</Badge>}
              </div>
              {s.contact && (
                <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                  <Phone className="w-3 h-3" /> {s.contact}
                </p>
              )}
              <div className="grid grid-cols-3 gap-2 mt-3 text-center">
                <div className="bg-muted/50 rounded-lg p-2">
                  <p className="font-bold text-sm sm:text-base">{pesos(s.ventasMes ?? 0)}</p>
                  <p className="text-[11px] text-muted-foreground">Vendido en {mes}</p>
                </div>
                <div className="bg-muted/50 rounded-lg p-2">
                  <p className="font-bold text-sm sm:text-base">{(s.unidadesMes ?? 0).toLocaleString('es-CO')}</p>
                  <p className="text-[11px] text-muted-foreground">Unidades</p>
                </div>
                <div className="bg-muted/50 rounded-lg p-2">
                  <p className="font-bold text-sm sm:text-base">{(s.facturasMes ?? 0).toLocaleString('es-CO')}</p>
                  <p className="text-[11px] text-muted-foreground">Facturas</p>
                </div>
              </div>
              {totalMes > 0 && s.status === 'activo' && (
                <div className="mt-2 h-1.5 rounded-full bg-muted overflow-hidden">
                  <div className="h-full bg-primary" style={{ width: `${participacion}%` }} />
                </div>
              )}
              <p className="text-xs text-muted-foreground mt-2">
                {totalMes > 0 && s.status === 'activo' && `${participacion.toFixed(1)}% de lo vendido · `}
                {comision > 0 && `Comisión estimada ${pesos(comision)} (${s.commission}%) · `}
                {s.ultimaVenta
                  ? `Última venta ${formatDistanceToNow(new Date(s.ultimaVenta), { addSuffix: true, locale: es })}`
                  : 'Sin ventas registradas'}
              </p>
            </div>
            {isAdmin && (
              <Button variant="ghost" size="icon" onClick={() => openForm(s)} aria-label="Editar">
                <Edit2 className="w-4 h-4" />
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    );
  };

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

      <div className="container max-w-3xl mx-auto px-4 py-6">
        <header className="flex items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="text-3xl font-bold text-foreground">Vendedores</h1>
            <p className="text-muted-foreground text-sm">Tu equipo: quién vende y cuánto en {mes}</p>
          </div>
          {isAdmin && (
            <Button onClick={() => openForm(null)} className="gap-2 shrink-0">
              <Plus className="w-4 h-4" /> Nuevo
            </Button>
          )}
        </header>

        {sellers.length > 0 && (
          <div className="grid grid-cols-3 gap-3 mb-6">
            <div className="bg-card border rounded-lg p-3">
              <p className="text-xs text-muted-foreground">Activos</p>
              <p className="text-xl font-bold">{activos.length}</p>
            </div>
            <div className="bg-card border rounded-lg p-3">
              <p className="text-xs text-muted-foreground">Vendido en {mes}</p>
              <p className="text-xl font-bold">{pesos(totalMes)}</p>
            </div>
            <div className="bg-card border rounded-lg p-3">
              <p className="text-xs text-muted-foreground">Unidades</p>
              <p className="text-xl font-bold">{unidadesMes.toLocaleString('es-CO')}</p>
            </div>
          </div>
        )}

        {activos.length > 0 && (
          <div className="space-y-3 mb-8">
            {activos.map((s, i) => <Fila key={s.id} s={s} puesto={i + 1} />)}
          </div>
        )}

        {inactivos.length > 0 && (
          <div className="opacity-60 space-y-3">
            <h2 className="text-sm font-medium text-muted-foreground">Inactivos ({inactivos.length})</h2>
            {inactivos.map(s => <Fila key={s.id} s={s} />)}
          </div>
        )}

        {sellers.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Users className="w-10 h-10 text-muted-foreground mb-4" />
            <h3 className="text-xl mb-2">Aún no tienes vendedores</h3>
            <p className="text-muted-foreground mb-6 max-w-sm text-sm">
              Agrega a las personas de tu equipo para saber quién vendió cada cosa.
              Los mayoristas y revendedores se registran como clientes.
            </p>
            {isAdmin && <Button onClick={() => openForm(null)}>+ Agregar vendedor</Button>}
          </div>
        )}
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar vendedor' : 'Nuevo vendedor'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Nombre *</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="contact">Contacto</Label>
              <Input id="contact" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Teléfono o WhatsApp" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-2">
                <Label>Rol</Label>
                <Select value={role} onValueChange={(v) => setRole(v as SellerRole)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="asesor">Asesor</SelectItem>
                    <SelectItem value="interno">Interno</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Estado</Label>
                <Select value={status} onValueChange={(v) => setStatus(v as SellerStatus)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="activo">Activo</SelectItem>
                    <SelectItem value="inactivo">Inactivo</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="commission">Comisión %</Label>
                <Input id="commission" type="number" min={0} max={100} step="0.5" value={commission}
                  onChange={(e) => setCommission(Number(e.target.value))} />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="notes">Notas</Label>
              <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
            </div>
            <p className="text-xs text-muted-foreground">
              Para retirar a alguien márcalo como inactivo: así se conserva el historial de sus ventas.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={!name.trim()}>{editing ? 'Guardar' : 'Crear'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Sellers;
