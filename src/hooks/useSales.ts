import { fetchAll } from "@/lib/fetchAll";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  Sale,
  Product,
  Seller,
  OrderStatus,
  SalesChannel,
  OperationalStatus,
  SaleType,
  SaleSource,
} from "@/types";
import { useToast } from "@/hooks/use-toast";
import { useCompany } from "@/hooks/useCompany";

// Labels para estados operativos
export const OPERATIONAL_STATUS_LABELS: Record<OperationalStatus, string> = {
  nuevo: "Nuevo",
  contactado: "Contactado",
  confirmado: "Confirmado",
  sin_respuesta: "Sin respuesta",
  en_ruta: "En ruta",
  entregado: "Entregado",
  riesgo_devolucion: "En riesgo",
};

// Tipo para input de venta - ahora con saleType obligatorio
interface SaleInput extends Omit<
  Sale,
  | "id"
  | "createdAt"
  | "updatedAt"
  | "product"
  | "seller"
  | "operationalStatus"
  | "statusUpdatedAt"
  | "myProfitAmount"
  | "partnerProfitAmount"
> {
  relatedCreativeId?: string;
  operationalStatus?: OperationalStatus;
  // Pricing fields
  resellerPrice?: number;
  finalPrice?: number;
  // Sale source fields
  saleSource: SaleSource;
  myPercentage: number;
  partnerPercentage: number;
  myProfitAmount?: number;
  partnerProfitAmount?: number;
}

/**
 * Qué ventas pide cada pantalla. Antes TODAS las pantallas bajaban el historial
 * completo (6.190 líneas de Ébano ≈ 12 MB) cada vez que se abrían.
 *  - reciente: últimos 90 días + todo lo pendiente de cobro (Inicio, Productos, IA, Tareas)
 *  - rango:    un periodo exacto (la pantalla Ventas pide solo el mes que muestra)
 *  - producto: todo el historial de UN producto (detalle de producto)
 * Las métricas del mes salen del servidor (metricas_ventas), no de esta lista.
 */
export type AlcanceVentas =
  | { tipo: "reciente" }
  | { tipo: "rango"; desde: string; hasta: string }
  | { tipo: "producto"; productId: string };

export const DIAS_RECIENTES = 90;

// Solo los campos que la app usa; antes se pedía la ficha completa (*) del producto y del vendedor.
const SELECT_VENTAS = `
  *,
  product:products(id, name, price, store_name, image_url, status, category, supplier_price, wholesale_price, suggested_price, is_featured, auto_promote, main_channel, delivery_type, created_at, updated_at),
  seller:sellers(id, name, contact, type, status),
  cliente:clientes(id, nombre, tipo)
`;

function claveAlcance(a: AlcanceVentas): string {
  if (a.tipo === "rango") return `rango:${a.desde}:${a.hasta}`;
  if (a.tipo === "producto") return `producto:${a.productId}`;
  return "reciente";
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapSale(s: any): Sale {
  return {
          id: s.id,
          // Tipo de venta - mapear desde DB
          saleType: (s.sale_type as SaleType) || (s.cliente_id ? "revendedor" : "directa"),
          productId: s.product_id || "",
          product: s.product
            ? ({
                id: s.product.id,
                name: s.product.name,
                price: Number(s.product.price),
                storeName: s.product.store_name || undefined,
                imageUrl: s.product.image_url || undefined,
                description: s.product.description || undefined,
                createdAt: s.product.created_at,
                updatedAt: s.product.updated_at,
                // New pricing fields
                costPrice: Number(s.product.supplier_price) || 0,
                wholesalePrice: Number(s.product.wholesale_price) || 0,
                retailPrice: Number(s.product.suggested_price) || 0,
                // Legacy fields
                supplierPrice: Number(s.product.supplier_price) || 0,
                suggestedPrice: Number(s.product.suggested_price) || 0,
                status: s.product.status as Product["status"],
                isFeatured: s.product.is_featured || false,
                autoPromote: s.product.auto_promote || false,
                mainChannel: (s.product.main_channel as Product["mainChannel"]) || "whatsapp",
                deliveryType: (s.product.delivery_type as Product["deliveryType"]) || "contra_entrega",
                category: s.product.category || undefined,
              } as Product)
            : undefined,
          sellerId: s.seller_id || undefined,
          seller: s.seller
            ? {
                id: s.seller.id,
                name: s.seller.name,
                contact: s.seller.contact || undefined,
                type: (s.seller.type as Seller["type"]) || "asesor",
                status: s.seller.status as Seller["status"],
                notes: s.seller.notes || undefined,
                createdAt: s.seller.created_at,
                updatedAt: s.seller.updated_at,
              }
            : undefined,
          clienteId: s.cliente_id || undefined,
          cliente: s.cliente
            ? { id: s.cliente.id, nombre: s.cliente.nombre, tipo: s.cliente.tipo }
            : undefined,
          clientName: s.client_name || undefined,
          clientPhone: s.client_phone || undefined,
          salesChannel: (s.sales_channel as SalesChannel) || undefined,
          quantity: s.quantity,
          unitPrice: Number(s.unit_price),
          totalAmount: Number(s.total_amount),
          paymentMethod: s.payment_method || undefined,
          paymentStatus: s.payment_status as Sale["paymentStatus"],
          orderStatus: (s.order_status as OrderStatus) || "pendiente",
          saleDate: s.sale_date,
          notes: s.notes || undefined,
          createdAt: s.created_at,
          updatedAt: s.updated_at,
          // Financial freeze fields
          costAtSale: Number(s.cost_at_sale) || 0,
          marginAtSale: Number(s.margin_at_sale) || 0,
          marginPercentAtSale: Number(s.margin_percent_at_sale) || 0,
          relatedCreativeId: s.related_creative_id || undefined,
          // Reseller pricing fields
          resellerPrice: Number(s.reseller_price) || Number(s.unit_price) || 0,
          finalPrice: Number(s.final_price) || 0,
          resellerProfit: Number(s.reseller_profit) || 0,
          // Operational tracking fields
          operationalStatus: (s.operational_status as OperationalStatus) || "nuevo",
          statusUpdatedAt: s.status_updated_at || undefined,
          // Sale source & profit split
          saleSource: ((s as any).sale_source as SaleSource) || "digital",
          myPercentage: Number((s as any).my_percentage) || 100,
          partnerPercentage: Number((s as any).partner_percentage) || 0,
          myProfitAmount: Number((s as any).my_profit_amount) || 0,
          partnerProfitAmount: Number((s as any).partner_profit_amount) || 0,
        };
}

async function pedirVentas(companyId: string, alcance: AlcanceVentas): Promise<Sale[]> {
  const { data, error } = await fetchAll(() => {
    let q = supabase.from("sales").select(SELECT_VENTAS).eq("company_id", companyId);
    if (alcance.tipo === "rango") {
      q = q.gte("sale_date", alcance.desde).lt("sale_date", alcance.hasta);
    } else if (alcance.tipo === "producto") {
      q = q.eq("product_id", alcance.productId);
    } else {
      const desde = new Date(Date.now() - DIAS_RECIENTES * 86_400_000).toISOString();
      q = q.or(`sale_date.gte."${desde}",payment_status.eq.pendiente`);
    }
    return q.order("sale_date", { ascending: false }).order("id", { ascending: true });
  });
  if (error) throw error;
  return (data || []).map(mapSale);
}

export function useSales(alcance: AlcanceVentas = { tipo: "reciente" }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { companyId, loading: companyLoading } = useCompany();

  const query = useQuery({
    queryKey: ["sales", companyId, claveAlcance(alcance)],
    enabled: !!companyId,
    staleTime: 2 * 60 * 1000,
    queryFn: async () => {
      try {
        return await pedirVentas(companyId!, alcance);
      } catch (e) {
        toast({ title: "Error", description: "No se pudieron cargar las ventas", variant: "destructive" });
        throw e;
      }
    },
  });

  const sales = query.data ?? [];
  const loading = companyLoading || (!!companyId && query.isLoading);

  // Después de crear/editar/borrar: se refrescan todas las listas de ventas de la empresa.
  const fetchSales = async () => {
    await queryClient.invalidateQueries({ queryKey: ["sales", companyId] });
    await queryClient.invalidateQueries({ queryKey: ["metricas-ventas", companyId] });
  };

  // Helper: Obtener producto para congelado financiero
  const getProductForFreeze = async (productId: string): Promise<Product | null> => {
    const { data } = await supabase.from("products").select("*").eq("id", productId).maybeSingle();

    if (!data) return null;

    return {
      id: data.id,
      name: data.name,
      costPrice: Number(data.supplier_price) || 0,
      wholesalePrice: Number(data.wholesale_price) || 0,
      retailPrice: Number(data.suggested_price) || 0,
      price: Number(data.price),
      supplierPrice: Number(data.supplier_price) || 0,
      suggestedPrice: Number(data.suggested_price) || 0,
      status: data.status,
      isFeatured: data.is_featured || false,
      autoPromote: data.auto_promote || false,
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    } as Product;
  };

  const addSale = async (sale: SaleInput) => {
    // Validación obligatoria: tipo de venta
    if (!sale.saleType) {
      toast({
        title: "Error",
        description: "Debes seleccionar el tipo de venta",
        variant: "destructive",
      });
      return null;
    }

    // Validaciones según tipo
    if (sale.saleType === "revendedor" && !sale.clienteId) {
      toast({
        title: "Error",
        description: "Debes seleccionar el mayorista o revendedor que compra",
        variant: "destructive",
      });
      return null;
    }

    if (sale.saleType === "directa" && !sale.finalPrice) {
      toast({
        title: "Error",
        description: "El precio final es obligatorio en ventas directas",
        variant: "destructive",
      });
      return null;
    }

    // Calcular precios según tipo de venta
    let costAtSale = 0;
    let marginAtSale = 0;
    let marginPercentAtSale = 0;
    let resellerProfit = 0;
    let unitPrice = 0;
    let totalAmount = 0;

    if (sale.productId) {
      const product = await getProductForFreeze(sale.productId);
      if (product) {
        costAtSale = product.costPrice || 0;

        if (sale.saleType === "directa") {
          // VENTA DIRECTA: unitPrice = finalPrice
          unitPrice = sale.finalPrice || 0;
          marginAtSale = unitPrice - costAtSale;
        } else {
          // VENTA A REVENDEDOR: unitPrice = resellerPrice
          unitPrice = sale.resellerPrice || sale.unitPrice;
          marginAtSale = unitPrice - costAtSale;
          // Ganancia del revendedor (informativa)
          if (sale.finalPrice && sale.finalPrice > 0) {
            resellerProfit = sale.finalPrice - unitPrice;
          }
        }

        totalAmount = unitPrice * sale.quantity;
        marginPercentAtSale =
          costAtSale > 0 ? Math.round(((unitPrice - costAtSale) / costAtSale) * 100 * 100) / 100 : 0;
      }
    }

    // Calculate profit split
    const totalProfit = marginAtSale * sale.quantity;
    const effectiveMyPct = sale.saleSource === "digital" ? 100 : (sale.myPercentage ?? 100);
    const effectivePartnerPct = sale.saleSource === "digital" ? 0 : (sale.partnerPercentage ?? 0);
    const myProfitAmount = (totalProfit * effectiveMyPct) / 100;
    const partnerProfitAmount = (totalProfit * effectivePartnerPct) / 100;

    const { data, error } = await supabase
      .from("sales")
      .insert({
        sale_type: sale.saleType,
        product_id: sale.productId,
        // seller_id = quién vendió (equipo); cliente_id = quién compró (mayorista)
        seller_id: sale.sellerId || null,
        cliente_id: sale.saleType === "revendedor" ? sale.clienteId || null : null,
        client_name: sale.clientName || null,
        client_phone: sale.clientPhone || null,
        sales_channel: sale.salesChannel || "whatsapp",
        quantity: sale.quantity,
        unit_price: unitPrice,
        total_amount: totalAmount,
        payment_method: sale.paymentMethod || null,
        payment_status: sale.paymentStatus || "pendiente",
        order_status: sale.orderStatus || "pendiente",
        sale_date: sale.saleDate,
        notes: sale.notes || null,
        // Financial freeze fields
        cost_at_sale: costAtSale,
        margin_at_sale: marginAtSale,
        margin_percent_at_sale: marginPercentAtSale,
        // Pricing fields
        reseller_price: sale.saleType === "revendedor" ? sale.resellerPrice || unitPrice : null,
        final_price: sale.finalPrice || null,
        reseller_profit: resellerProfit,
        related_creative_id: sale.relatedCreativeId || null,
        // Sale source & profit split
        sale_source: sale.saleSource || "digital",
        my_percentage: effectiveMyPct,
        partner_percentage: effectivePartnerPct,
        my_profit_amount: myProfitAmount,
        partner_profit_amount: partnerProfitAmount,
        company_id: companyId,
      })
      .select()
      .single();

    if (error) {
      console.log("SUPABASE SALES ERROR:", error);

      toast({
        title: "Error real",
        description: error.message,
        variant: "destructive",
      });
      return null;
    }

    // Mostrar alerta si la venta tiene margen negativo
    if (marginAtSale < 0) {
      toast({
        title: "⚠️ Venta con pérdida",
        description: `Margen negativo: $${marginAtSale.toLocaleString()}`,
        variant: "destructive",
      });
    } else {
      const typeLabel = sale.saleType === "directa" ? "directa" : "a revendedor";
      toast({ title: `Venta ${typeLabel} registrada` });
    }

    fetchSales();
    return data;
  };

  const updateSale = async (
    id: string,
    updates: Partial<Omit<Sale, "id" | "createdAt" | "updatedAt" | "product" | "seller">>,
  ) => {
    const updateData: Record<string, unknown> = {};

    if (updates.productId !== undefined) updateData.product_id = updates.productId;
    if (updates.sellerId !== undefined) updateData.seller_id = updates.sellerId || null;
    if (updates.clienteId !== undefined) updateData.cliente_id = updates.clienteId || null;
    if (updates.clientName !== undefined) updateData.client_name = updates.clientName;
    if (updates.clientPhone !== undefined) updateData.client_phone = updates.clientPhone;
    if (updates.salesChannel !== undefined) updateData.sales_channel = updates.salesChannel;
    if (updates.paymentMethod !== undefined) updateData.payment_method = updates.paymentMethod;
    if (updates.paymentStatus !== undefined) updateData.payment_status = updates.paymentStatus;
    if (updates.orderStatus !== undefined) updateData.order_status = updates.orderStatus;
    if (updates.saleDate !== undefined) updateData.sale_date = updates.saleDate;
    if (updates.notes !== undefined) updateData.notes = updates.notes;
    if (updates.saleSource !== undefined) updateData.sale_source = updates.saleSource;

    // Recalculate financial fields if relevant fields changed
    const needsRecalc = updates.productId !== undefined || updates.quantity !== undefined ||
      updates.unitPrice !== undefined || updates.resellerPrice !== undefined ||
      updates.finalPrice !== undefined || updates.saleType !== undefined ||
      updates.myPercentage !== undefined || updates.partnerPercentage !== undefined ||
      updates.saleSource !== undefined;

    if (needsRecalc) {
      // Get current sale to merge with updates
      const currentSale = sales.find(s => s.id === id);
      if (currentSale) {
        const saleType = updates.saleType ?? currentSale.saleType;
        const productId = updates.productId ?? currentSale.productId;
        const quantity = updates.quantity ?? currentSale.quantity;
        const saleSource = updates.saleSource ?? currentSale.saleSource;
        const myPct = updates.myPercentage ?? currentSale.myPercentage;
        const partnerPct = updates.partnerPercentage ?? currentSale.partnerPercentage;

        let costAtSale = currentSale.costAtSale || 0;
        if (updates.productId !== undefined && productId) {
          const product = await getProductForFreeze(productId);
          if (product) costAtSale = product.costPrice || 0;
        }

        let unitPrice: number;
        if (saleType === "directa") {
          unitPrice = updates.finalPrice ?? currentSale.finalPrice ?? currentSale.unitPrice;
        } else {
          unitPrice = updates.resellerPrice ?? currentSale.resellerPrice ?? currentSale.unitPrice;
        }

        const totalAmount = unitPrice * quantity;
        const marginAtSale = unitPrice - costAtSale;
        const marginPercentAtSale = costAtSale > 0
          ? Math.round(((unitPrice - costAtSale) / costAtSale) * 100 * 100) / 100
          : 0;

        const totalProfit = marginAtSale * quantity;
        const effectiveMyPct = saleSource === "digital" ? 100 : (myPct ?? 100);
        const effectivePartnerPct = saleSource === "digital" ? 0 : (partnerPct ?? 0);
        const myProfitAmount = (totalProfit * effectiveMyPct) / 100;
        const partnerProfitAmount = (totalProfit * effectivePartnerPct) / 100;

        let resellerProfit = 0;
        const fp = updates.finalPrice ?? currentSale.finalPrice ?? 0;
        if (saleType === "revendedor" && fp > 0) {
          resellerProfit = fp - unitPrice;
        }

        updateData.sale_type = saleType;
        updateData.quantity = quantity;
        updateData.unit_price = unitPrice;
        updateData.total_amount = totalAmount;
        updateData.cost_at_sale = costAtSale;
        updateData.margin_at_sale = marginAtSale;
        updateData.margin_percent_at_sale = marginPercentAtSale;
        updateData.my_percentage = effectiveMyPct;
        updateData.partner_percentage = effectivePartnerPct;
        updateData.my_profit_amount = myProfitAmount;
        updateData.partner_profit_amount = partnerProfitAmount;
        updateData.reseller_price = saleType === "revendedor" ? (updates.resellerPrice ?? currentSale.resellerPrice ?? unitPrice) : null;
        updateData.final_price = fp || null;
        updateData.reseller_profit = resellerProfit;
        // Nunca se borra quién vendió; el cliente mayorista solo aplica a ventas a revendedor.
        if (saleType !== "revendedor") updateData.cliente_id = null;
      }
    }

    const { error } = await supabase.from("sales").update(updateData).eq("id", id);

    if (error) {
      toast({
        title: "Error",
        description: "No se pudo actualizar la venta",
        variant: "destructive",
      });
      return false;
    }

    toast({ title: "Venta actualizada" });
    fetchSales();
    return true;
  };

  const recalculateAllSales = async (): Promise<{ updated: number; errors: number }> => {
    if (!companyId) return { updated: 0, errors: 0 };
    const { data: allSales, error: fetchError } = await supabase
      .from("sales")
      .select("id, sale_type, quantity, unit_price, cost_at_sale, reseller_price, final_price, sale_source, my_percentage, partner_percentage, product_id")
      .eq("company_id", companyId)
      .order("sale_date", { ascending: false });

    if (fetchError || !allSales) {
      toast({ title: "Error", description: "No se pudieron obtener las ventas", variant: "destructive" });
      return { updated: 0, errors: 1 };
    }

    let updated = 0;
    let errors = 0;

    for (const sale of allSales) {
      const costAtSale = Number(sale.cost_at_sale) || 0;
      const unitPrice = Number(sale.unit_price) || 0;
      const quantity = Number(sale.quantity) || 1;
      const saleSource = sale.sale_source || "digital";
      const myPct = saleSource === "digital" ? 100 : (Number(sale.my_percentage) ?? 100);
      const partnerPct = saleSource === "digital" ? 0 : (Number(sale.partner_percentage) ?? 0);

      const marginAtSale = unitPrice - costAtSale;
      const marginPercentAtSale = costAtSale > 0
        ? Math.round(((unitPrice - costAtSale) / costAtSale) * 100 * 100) / 100
        : 0;
      const totalAmount = unitPrice * quantity;
      const totalProfit = marginAtSale * quantity;
      const myProfitAmount = (totalProfit * myPct) / 100;
      const partnerProfitAmount = (totalProfit * partnerPct) / 100;

      let resellerProfit = 0;
      const fp = Number(sale.final_price) || 0;
      if (sale.sale_type === "revendedor" && fp > 0) {
        resellerProfit = fp - unitPrice;
      }

      const { error } = await supabase
        .from("sales")
        .update({
          total_amount: totalAmount,
          margin_at_sale: marginAtSale,
          margin_percent_at_sale: marginPercentAtSale,
          my_percentage: myPct,
          partner_percentage: partnerPct,
          my_profit_amount: myProfitAmount,
          partner_profit_amount: partnerProfitAmount,
          reseller_profit: resellerProfit,
        })
        .eq("id", sale.id);

      if (error) {
        errors++;
      } else {
        updated++;
      }
    }

    return { updated, errors };
  };

  const deleteSale = async (id: string) => {
    const { error } = await supabase.from("sales").delete().eq("id", id);

    if (error) {
      toast({
        title: "Error",
        description: "No se pudo eliminar la venta",
        variant: "destructive",
      });
      return false;
    }

    fetchSales();
    toast({ title: "Venta eliminada" });
    return true;
  };

  const updateOperationalStatus = async (id: string, newStatus: OperationalStatus): Promise<boolean> => {
    const { error } = await supabase
      .from("sales")
      .update({
        operational_status: newStatus,
        status_updated_at: new Date().toISOString(),
      })
      .eq("id", id);

    if (error) {
      toast({
        title: "Error",
        description: "No se pudo actualizar el estado",
        variant: "destructive",
      });
      return false;
    }

    toast({ title: `Estado: ${OPERATIONAL_STATUS_LABELS[newStatus]}` });
    fetchSales();
    return true;
  };

  return {
    sales,
    loading,
    addSale,
    updateSale,
    deleteSale,
    updateOperationalStatus,
    recalculateAllSales,
    refetch: fetchSales,
  };
}

/** Años con ventas (del primer registro a hoy), sin bajar el historial: una sola fila. */
export function useAniosVentas(): number[] {
  const { companyId } = useCompany();
  const hoyY = new Date().getFullYear();
  const { data: primerAnio } = useQuery({
    queryKey: ["sales-primer-anio", companyId],
    enabled: !!companyId,
    staleTime: 30 * 60 * 1000,
    queryFn: async () => {
      const { data } = await supabase
        .from("sales")
        .select("sale_date")
        .eq("company_id", companyId!)
        .order("sale_date", { ascending: true })
        .limit(1)
        .maybeSingle();
      return data?.sale_date ? new Date(data.sale_date).getFullYear() : hoyY;
    },
  });
  const desde = Math.min(primerAnio ?? hoyY, hoyY);
  return Array.from({ length: hoyY - desde + 1 }, (_, i) => hoyY - i);
}

/** Rango de un mes en hora de Colombia, listo para filtrar sale_date en el servidor. */
export function rangoMes(anio: number, mes0: number): { desde: string; hasta: string } {
  const pad = (n: number) => String(n).padStart(2, "0");
  const sig = mes0 === 11 ? { a: anio + 1, m: 0 } : { a: anio, m: mes0 + 1 };
  return {
    desde: `${anio}-${pad(mes0 + 1)}-01T00:00:00-05:00`,
    hasta: `${sig.a}-${pad(sig.m + 1)}-01T00:00:00-05:00`,
  };
}
