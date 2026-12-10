import { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useCompany, type Modulo } from '@/hooks/useCompany';

/**
 * Bloquea una pantalla si la empresa del usuario no tiene ese módulo encendido.
 * Evita que alguien llegue escribiendo la dirección a algo que su empresa no usa.
 */
export function ModuloGate({ modulo, children }: { modulo: Modulo; children: ReactNode }) {
  const { loading, companyId, tieneModulo } = useCompany();

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-pulse text-muted-foreground">Cargando...</div>
      </div>
    );
  }

  if (companyId && !tieneModulo(modulo)) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
