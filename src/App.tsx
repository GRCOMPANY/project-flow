import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AdminRoute } from "@/components/AdminRoute";
import { SuperAdminRoute } from "@/components/SuperAdminRoute";
import { ModuloGate } from "@/components/ModuloGate";
import { lazy, Suspense } from "react";
// Inicio va en el archivo principal: es la pantalla que todos abren primero.
import CommandCenter from "./pages/CommandCenter";

// Cada pantalla se descarga cuando alguien entra a ella (antes: un solo archivo de 1,5 MB con todo).

const Auth = lazy(() => import("./pages/Auth"));
const Restablecer = lazy(() => import("./pages/Restablecer"));
const LandingPage = lazy(() => import("./pages/LandingPage"));
const Products = lazy(() => import("./pages/Products"));
const ProductDetail = lazy(() => import("./pages/ProductDetail"));
const Creatives = lazy(() => import("./pages/Creatives"));
const Suppliers = lazy(() => import("./pages/Suppliers"));
const Sellers = lazy(() => import("./pages/Sellers"));
const Clientes = lazy(() => import("./pages/Clientes"));
const Sales = lazy(() => import("./pages/Sales"));
const Facturar = lazy(() => import("./pages/Facturar"));
const Facturas = lazy(() => import("./pages/Facturas"));
const Inventario = lazy(() => import("./pages/Inventario"));
const AI = lazy(() => import("./pages/AI"));
const Tasks = lazy(() => import("./pages/Tasks"));
const NotFound = lazy(() => import("./pages/NotFound"));
const CatalogoPublico = lazy(() => import("./pages/CatalogoPublico"));
const TiendaPublica = lazy(() => import("./pages/TiendaPublica"));
const ProductoDetalle = lazy(() => import("./pages/ProductoDetalle"));
const TiendaConfig = lazy(() => import("./pages/TiendaConfig"));
const Registro = lazy(() => import("./pages/Registro"));
const SuperAdmin = lazy(() => import("./pages/SuperAdmin"));

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false } },
});

const Cargando = () => (
  <div className="min-h-screen bg-background flex items-center justify-center">
    <div className="animate-pulse text-muted-foreground">Cargando...</div>
  </div>
);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <Suspense fallback={<Cargando />}>
          <Routes>
            <Route path="/landing" element={<LandingPage />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/restablecer" element={<Restablecer />} />
            <Route path="/registro" element={<Registro />} />
            <Route path="/catalogo" element={<CatalogoPublico />} />
            <Route path="/tienda" element={<TiendaPublica />} />
            <Route path="/tienda/:slug" element={<TiendaPublica />} />
            <Route path="/producto/:id" element={<ProductoDetalle />} />
            <Route path="/" element={<ProtectedRoute><CommandCenter /></ProtectedRoute>} />
            <Route path="/products" element={<ProtectedRoute><ModuloGate modulo="productos"><Products /></ModuloGate></ProtectedRoute>} />
            <Route path="/products/:id" element={<ProtectedRoute><ModuloGate modulo="productos"><ProductDetail /></ModuloGate></ProtectedRoute>} />
            <Route path="/creatives" element={<ProtectedRoute><ModuloGate modulo="creativos"><Creatives /></ModuloGate></ProtectedRoute>} />
            <Route path="/sellers" element={<ProtectedRoute><ModuloGate modulo="vendedores"><Sellers /></ModuloGate></ProtectedRoute>} />
            <Route path="/clientes" element={<ProtectedRoute><ModuloGate modulo="revendedores"><Clientes /></ModuloGate></ProtectedRoute>} />
            <Route path="/facturar" element={<ProtectedRoute><ModuloGate modulo="inventario"><Facturar /></ModuloGate></ProtectedRoute>} />
            <Route path="/facturas" element={<ProtectedRoute><ModuloGate modulo="inventario"><Facturas /></ModuloGate></ProtectedRoute>} />
            <Route path="/inventario" element={<ProtectedRoute><ModuloGate modulo="inventario"><Inventario /></ModuloGate></ProtectedRoute>} />
            <Route path="/sales" element={<ProtectedRoute><ModuloGate modulo="ventas"><Sales /></ModuloGate></ProtectedRoute>} />
            <Route path="/tasks" element={<ProtectedRoute><ModuloGate modulo="tareas"><Tasks /></ModuloGate></ProtectedRoute>} />
            {/* Admin-only routes */}
            <Route path="/suppliers" element={<AdminRoute><ModuloGate modulo="proveedores"><Suppliers /></ModuloGate></AdminRoute>} />
            <Route path="/ai" element={<AdminRoute><ModuloGate modulo="ia"><AI /></ModuloGate></AdminRoute>} />
            <Route path="/tienda-config" element={<AdminRoute><ModuloGate modulo="tienda"><TiendaConfig /></ModuloGate></AdminRoute>} />
            <Route path="/superadmin" element={<SuperAdminRoute><SuperAdmin /></SuperAdminRoute>} />
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;