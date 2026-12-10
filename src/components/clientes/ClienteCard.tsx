import { Cliente } from '@/types';
import { CLIENTE_TIPO_LABELS } from '@/hooks/useClientes';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { 
  Users, 
  Phone, 
  Edit2, 
  Power, 
  DollarSign, 
  Clock, 
  ShoppingCart,
  Eye 
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';

interface ClienteCardProps {
  cliente: Cliente;
  isAdmin: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onViewDetail: () => void;
}

export function ClienteCard({ 
  cliente, 
  isAdmin, 
  onEdit, 
  onDelete,
  onViewDetail 
}: ClienteCardProps) {
  const hasPendingBalance = cliente.porCobrar > 0;
  
  return (
    <Card className={`hover:shadow-md transition-shadow ${hasPendingBalance ? 'border-amber-500/50' : ''}`}>
      <CardContent className="p-6">
        <div className="flex items-start justify-between gap-4">
          {/* Main Info */}
          <div className="flex items-start gap-4 flex-1">
            <div className="w-12 h-12 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
              <Users className="w-6 h-6 text-primary" />
            </div>
            
            <div className="flex-1 min-w-0">
              {/* Header */}
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg font-semibold text-foreground">{cliente.nombre}</h3>
                <Badge variant="outline">{CLIENTE_TIPO_LABELS[cliente.tipo]}</Badge>
                {!cliente.activo && <Badge variant="secondary">inactivo</Badge>}
              </div>
              
              {/* Contact */}
              {(cliente.contacto || cliente.ciudad) && (
                <p className="text-sm text-muted-foreground flex items-center gap-1 mt-1">
                  <Phone className="w-3 h-3" /> {[cliente.contacto, cliente.ciudad].filter(Boolean).join(' · ')}
                </p>
              )}
              
              {/* Stats Row */}
              <div className="grid grid-cols-3 gap-4 mt-4">
                <div className="text-center p-3 bg-muted/50 rounded-lg">
                  <div className="flex items-center justify-center gap-1 text-muted-foreground mb-1">
                    <ShoppingCart className="w-3 h-3" />
                  </div>
                  <p className="text-lg font-bold">
                    ${cliente.comprado.toLocaleString('es-CO')}
                  </p>
                  <p className="text-xs text-muted-foreground">Total comprado</p>
                </div>
                
                <div className={`text-center p-3 rounded-lg ${
                  hasPendingBalance ? 'bg-amber-500/10' : 'bg-muted/50'
                }`}>
                  <div className="flex items-center justify-center gap-1 text-muted-foreground mb-1">
                    <Clock className="w-3 h-3" />
                  </div>
                  <p className={`text-lg font-bold ${hasPendingBalance ? 'text-amber-600' : ''}`}>
                    ${cliente.porCobrar.toLocaleString('es-CO')}
                  </p>
                  <p className="text-xs text-muted-foreground">Por cobrar</p>
                </div>
                
                <div className="text-center p-3 bg-muted/50 rounded-lg">
                  <div className="flex items-center justify-center gap-1 text-muted-foreground mb-1">
                    <DollarSign className="w-3 h-3" />
                  </div>
                  <p className="text-lg font-bold">
                    {cliente.compras}
                  </p>
                  <p className="text-xs text-muted-foreground">Compras</p>
                </div>
              </div>
              
              {/* Last Sale */}
              {cliente.ultimaCompra && (
                <p className="text-xs text-muted-foreground mt-3">
                  Última compra: {formatDistanceToNow(new Date(cliente.ultimaCompra!), { 
                    addSuffix: true, 
                    locale: es 
                  })}
                </p>
              )}
              
              {/* Notes */}
              {cliente.notas && (
                <p className="text-sm text-muted-foreground mt-2 italic border-l-2 border-muted pl-2">
                  {cliente.notas}
                </p>
              )}
            </div>
          </div>
          
          {/* Actions */}
          <div className="flex flex-col gap-2">
            <Button variant="outline" size="sm" onClick={onViewDetail} className="gap-1">
              <Eye className="w-4 h-4" />
              Detalle
            </Button>
            
            {isAdmin && (
              <div className="flex gap-1">
                <Button variant="ghost" size="icon" onClick={onEdit}>
                  <Edit2 className="w-4 h-4" />
                </Button>
                <Button variant="ghost" size="icon" onClick={onDelete}
                  title={cliente.activo ? 'Marcar inactivo' : 'Reactivar'}
                  aria-label={cliente.activo ? 'Marcar inactivo' : 'Reactivar'}>
                  <Power className={`w-4 h-4 ${cliente.activo ? 'text-muted-foreground' : 'text-emerald-600'}`} />
                </Button>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
