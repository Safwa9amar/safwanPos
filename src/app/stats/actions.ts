
"use server";

import prisma from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { roundMoney, sumMoney } from "@/lib/money";
import { format } from "date-fns";

type DateRange = { from: Date; to: Date };

/** The shape every path out of {@link getStatsData} returns. */
type StatsResult = {
  error?: string;
  totalRevenue: number;
  totalSales: number;
  totalItemsSold: number;
  totalProfit: number;
  salesChartData: { date: string; total: number }[];
  topProducts: { name: string; quantity: number }[];
  totalSuppliers: number;
  totalPurchaseOrders: number;
  totalPOCost: number;
  topSuppliers: { name: string; total: number }[];
};

const EMPTY_STATS: StatsResult = {
  totalRevenue: 0,
  totalSales: 0,
  totalItemsSold: 0,
  totalProfit: 0,
  salesChartData: [],
  topProducts: [],
  totalSuppliers: 0,
  totalPurchaseOrders: 0,
  totalPOCost: 0,
  topSuppliers: [],
};

type PricePoint = { price: number; purchaseDate: Date };

/**
 * The cost price in effect on `when`: the most recent purchase at or before
 * that moment. `points` must be sorted ascending by `purchaseDate`, which lets
 * this binary-search instead of issuing a query per sale item.
 */
function costPriceAt(points: PricePoint[], when: Date): number {
  let low = 0;
  let high = points.length - 1;
  let found = -1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (points[mid].purchaseDate.getTime() <= when.getTime()) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  // No purchase recorded before the sale: fall back to zero cost, as before.
  return found === -1 ? 0 : points[found].price;
}

/**
 * Aggregate sales, profit and purchasing figures for the signed-in tenant.
 *
 * The tenant is resolved from the session; it used to be an argument, so any
 * caller could read another shop's entire trading position.
 */
export async function getStatsData(dateRange?: DateRange): Promise<StatsResult> {
  const session = await getSession();
  if (!session) {
    return { ...EMPTY_STATS, error: "You are not signed in." };
  }
  const tenantId = session.tenantId;

  try {
    const baseWhere = { userId: tenantId };
    const dateFilter = dateRange
      ? {
          saleDate: {
            gte: dateRange.from,
            lte: dateRange.to,
          },
        }
      : {};

    const saleWhereClause = { ...baseWhere, ...dateFilter };

    const poWhereClause = dateRange
      ? {
          ...baseWhere,
          orderDate: {
              gte: dateRange.from,
              lte: dateRange.to,
          }
      } : baseWhere;

    const expenseWhereClause = dateRange
      ? {
          ...baseWhere,
          expenseDate: {
            gte: dateRange.from,
            lte: dateRange.to,
          },
        }
      : baseWhere;

    // --- Sales & Profit Calculations ---
    // Only the columns the arithmetic below needs: this used to pull whole
    // `Product` rows for every line of every sale in the range.
    const sales = await prisma.sale.findMany({
        where: saleWhereClause,
        select: {
            saleDate: true,
            totalAmount: true,
            discount: true,
            items: {
                select: { productId: true, price: true, quantity: true },
            },
        },
    });

    // One query for every product's cost history, grouped in memory. The
    // previous version ran a `purchasePriceHistory` query *per sale item*
    // inside a double loop — tens of thousands of round-trips for a busy shop,
    // and it was not scoped to the tenant either.
    const productIds = Array.from(
      new Set(sales.flatMap((sale) => sale.items.map((item) => item.productId)))
    );

    const priceHistory = productIds.length
      ? await prisma.purchasePriceHistory.findMany({
          where: { productId: { in: productIds }, userId: tenantId },
          select: { productId: true, price: true, purchaseDate: true },
          orderBy: { purchaseDate: "asc" },
        })
      : [];

    const historyByProduct = new Map<string, PricePoint[]>();
    for (const point of priceHistory) {
      const list = historyByProduct.get(point.productId);
      if (list) {
        list.push(point);
      } else {
        historyByProduct.set(point.productId, [point]);
      }
    }

    // `totalAmount` is pre-discount; the sale-level discount lives in its own
    // column. Revenue and profit are both net of it.
    const totalRevenue = sumMoney(
      sales.map((sale) => sale.totalAmount - sale.discount)
    );

    const grossProfit = sumMoney(
      sales.map((sale) => {
        const itemProfit = sale.items.reduce((total, item) => {
          const costPrice = costPriceAt(
            historyByProduct.get(item.productId) ?? [],
            sale.saleDate
          );
          return total + (item.price - costPrice) * item.quantity;
        }, 0);
        return itemProfit - sale.discount;
      })
    );

    const totalExpensesResult = await prisma.expense.aggregate({
        _sum: {
            amount: true,
        },
        where: expenseWhereClause
    });
    const totalExpenses = totalExpensesResult._sum.amount || 0;

    const totalProfit = roundMoney(grossProfit - totalExpenses);

    const totalSales = sales.length;

    const totalItemsSoldResult = await prisma.saleItem.aggregate({
        _sum: {
            quantity: true,
        },
        where: {
            sale: saleWhereClause
        }
    });
    const totalItemsSold = totalItemsSoldResult._sum.quantity || 0;

    // --- Chart & Top Product Data ---
    // Bucket on the *local* calendar day. `toISOString()` buckets in UTC, which
    // pushed evening sales onto the next day and made the daily columns
    // disagree with the "Today" figure above them.
    const dailySales = sales.reduce((acc, sale) => {
        const date = format(sale.saleDate, 'yyyy-MM-dd');
        acc[date] = (acc[date] ?? 0) + (sale.totalAmount - sale.discount);
        return acc;
    }, {} as Record<string, number>);

    const salesChartData = Object.entries(dailySales)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, total]) => ({
            date,
            total: roundMoney(total),
        }));

    const topSellingProducts = await prisma.saleItem.groupBy({
        by: ['productId'],
        _sum: {
            quantity: true
        },
        where: {
            sale: saleWhereClause,
        },
        orderBy: {
            _sum: {
                quantity: 'desc'
            }
        },
        take: 5
    });

    const topProductIds = topSellingProducts.map(p => p.productId);
    const products = await prisma.product.findMany({
        where: { id: { in: topProductIds }, userId: tenantId },
        select: { id: true, name: true}
    });
    const productMap = new Map(products.map(p => [p.id, p.name]));

    const topProducts = topSellingProducts.map(item => ({
        name: productMap.get(item.productId) || 'Unknown',
        quantity: item._sum.quantity || 0,
    })).filter(p => p.quantity > 0);

    // --- Supplier & Purchase Order Stats ---
    const totalSuppliers = await prisma.supplier.count({ where: { userId: tenantId }});

    const poStats = await prisma.purchaseOrder.aggregate({
        _count: { id: true },
        _sum: { totalCost: true },
        where: poWhereClause
    });

    const topSuppliersByValue = await prisma.purchaseOrder.groupBy({
        by: ['supplierId'],
        _sum: {
            totalCost: true
        },
        where: poWhereClause,
        orderBy: {
            _sum: {
                totalCost: 'desc'
            }
        },
        take: 5
    });

    const supplierIds = topSuppliersByValue.map(s => s.supplierId).filter(Boolean) as string[];
    const suppliers = await prisma.supplier.findMany({
        where: { id: { in: supplierIds }, userId: tenantId },
        select: { id: true, name: true }
    });
    const supplierMap = new Map(suppliers.map(s => [s.id, s.name]));

    const topSuppliersData = topSuppliersByValue.map(item => ({
        name: item.supplierId ? supplierMap.get(item.supplierId) || 'Unknown' : 'Unknown',
        total: roundMoney(item._sum.totalCost || 0),
    })).filter(s => s.total > 0);

    return {
      totalRevenue,
      totalSales,
      totalItemsSold,
      totalProfit,
      salesChartData,
      topProducts,
      totalSuppliers,
      totalPurchaseOrders: poStats._count.id || 0,
      totalPOCost: roundMoney(poStats._sum.totalCost || 0),
      topSuppliers: topSuppliersData,
    };
  } catch (error) {
    console.error("Failed to fetch stats data:", error);
    return { ...EMPTY_STATS, error: "Failed to load statistics." };
  }
}
