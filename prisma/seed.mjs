/**
 * Seeds a local development database with a shop, staff accounts and enough
 * data to exercise the app.
 *
 * Safety: refuses to run against anything that is not localhost, so it can
 * never be pointed at the shared Vercel database by accident.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const url = process.env.DATABASE_URL ?? '';
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.error('Refusing to seed: DATABASE_URL does not point at localhost.');
  console.error(`  got: ${url.replace(/:\/\/[^@]*@/, '://***@')}`);
  process.exit(1);
}

const prisma = new PrismaClient();
const PASSWORD = 'PosTest!2026';
const hash = await bcrypt.hash(PASSWORD, 10);

// Wipe in dependency order so the seed is repeatable.
await prisma.saleItem.deleteMany();
await prisma.payment.deleteMany();
await prisma.sale.deleteMany();
await prisma.purchaseOrderItem.deleteMany();
await prisma.purchaseOrder.deleteMany();
await prisma.supplierPayment.deleteMany();
await prisma.supplierCredit.deleteMany();
await prisma.directPurchaseItem.deleteMany();
await prisma.directPurchase.deleteMany();
await prisma.purchasePriceHistory.deleteMany();
await prisma.barcode.deleteMany();
await prisma.product.deleteMany();
await prisma.category.deleteMany();
await prisma.customer.deleteMany();
await prisma.supplier.deleteMany();
await prisma.expense.deleteMany();
await prisma.expenseCategory.deleteMany();
await prisma.companyProfile.deleteMany();
await prisma.user.deleteMany();

const owner = await prisma.user.create({
  data: {
    email: 'admin@local.test', name: 'Shop Owner', password: hash,
    role: 'ADMIN', emailVerified: new Date(), subscriptionStatus: 'ACTIVE',
    companyProfile: {
      create: {
        name: 'SafwanPOS Demo Shop', address: '12 Rue des Oliviers, Alger',
        phone: '+213 555 01 02 03', email: 'contact@local.test',
        invoiceTitle: 'Sales Receipt', invoiceFooter: 'Thank you for your business!',
        taxId1Label: 'NIF', taxId1Value: '000216001234567',
        // The second tax ID is what used to crash the receipt screen.
        taxId2Label: 'RC', taxId2Value: '16/00-1234567B',
      },
    },
  },
});

// Staff accounts. `createdById` makes them members of the owner's tenant, so
// they must see the owner's catalogue rather than an empty shop.
const cashier = await prisma.user.create({
  data: {
    email: 'cashier@local.test', name: 'Amina (Cashier)', password: hash,
    role: 'CASHIER', emailVerified: new Date(), subscriptionStatus: 'ACTIVE',
    createdById: owner.id,
  },
});
const tech = await prisma.user.create({
  data: {
    email: 'repair@local.test', name: 'Yacine (Repairs)', password: hash,
    role: 'PHONE_REPAIR', emailVerified: new Date(), subscriptionStatus: 'ACTIVE',
    createdById: owner.id,
  },
});

// A second, unrelated shop. Nothing of the first shop may ever be visible here.
const rival = await prisma.user.create({
  data: {
    email: 'other-shop@local.test', name: 'Other Shop', password: hash,
    role: 'ADMIN', emailVerified: new Date(), subscriptionStatus: 'ACTIVE',
  },
});

const mk = (userId) => async (name) =>
  prisma.category.create({ data: { name, userId } });

const [drinks, snacks, household] = await Promise.all(
  ['Drinks', 'Snacks', 'Household'].map(mk(owner.id))
);
const rivalCat = await prisma.category.create({
  data: { name: 'Rival Stock', userId: rival.id },
});

const products = [
  ['Mineral Water 1.5L', 60, 45, 120, 'EACH', drinks.id, '6130001000015'],
  ['Orange Juice 1L', 180, 140, 40, 'EACH', drinks.id, '6130001000022'],
  ['Coffee 250g', 450, 360, 25, 'EACH', drinks.id, '6130001000039'],
  ['Potato Chips 150g', 120, 85, 60, 'EACH', snacks.id, '6130001000046'],
  ['Chocolate Bar', 90, 62, 200, 'EACH', snacks.id, '6130001000053'],
  ['Dates (loose)', 890, 700, 25.5, 'KG', snacks.id, '6130001000060'],
  ['Laundry Powder 3kg', 720, 580, 18, 'EACH', household.id, '6130001000077'],
  ['Dish Soap 500ml', 210, 160, 5, 'EACH', household.id, '6130001000084'],
  ['Bleach 1L', 150, 110, 0, 'EACH', household.id, '6130001000091'],
];

const created = [];
for (const [name, price, cost, stock, unit, categoryId, code] of products) {
  const p = await prisma.product.create({
    data: {
      name, price, stock, unit, categoryId, userId: owner.id,
      // Dish Soap (5) and Bleach (0) sit at or below this, so the low-stock and
      // out-of-stock states are both visible in the seeded shop.
      minStock: 10,
      barcodes: { create: { code, userId: owner.id } },
      priceHistory: {
        create: { price: cost, userId: owner.id, purchaseDate: new Date(Date.now() - 30 * 864e5) },
      },
    },
  });
  created.push(p);
}

await prisma.product.create({
  data: { name: 'Rival Secret Product', price: 999, stock: 5, unit: 'EACH',
          categoryId: rivalCat.id, userId: rival.id },
});

// One customer with a credit ceiling and one without, so the limit guard in
// `completeSale` can be exercised both ways.
const walkIn = await prisma.customer.create({
  data: {
    name: 'Karim Benali', phone: '+213 661 11 22 33', userId: owner.id,
    balance: 0, creditLimit: 5000,
  },
});
await prisma.customer.create({
  data: {
    name: 'Fatima Zohra', phone: '+213 770 44 55 66', userId: owner.id,
    balance: 0, creditLimit: null,
  },
});

const supplier = await prisma.supplier.create({
  data: { name: 'Grossiste Centre', phone: '+213 21 00 11 22', userId: owner.id, balance: 0 },
});

const expCat = await prisma.expenseCategory.create({
  data: { name: 'Rent', userId: owner.id },
});
await prisma.expense.create({
  data: { description: 'Shop rent — September', amount: 35000, userId: owner.id,
          categoryId: expCat.id, expenseDate: new Date() },
});

// A few completed cash sales so the reports and stats pages have something.
for (let i = 0; i < 6; i++) {
  const item = created[i % created.length];
  const qty = 1 + (i % 3);
  await prisma.sale.create({
    data: {
      userId: owner.id, paymentType: 'CASH',
      totalAmount: item.price * qty, discount: i === 2 ? 50 : 0,
      amountPaid: item.price * qty - (i === 2 ? 50 : 0),
      saleDate: new Date(Date.now() - i * 864e5),
      items: { create: { productId: item.id, quantity: qty, price: item.price, discount: 0 } },
    },
  });
}

console.log('Local database seeded.\n');
console.log('  Shop owner   admin@local.test        ADMIN         sees everything');
console.log('  Cashier      cashier@local.test      CASHIER       staff of the same shop');
console.log('  Technician   repair@local.test       PHONE_REPAIR  staff, /repairs access');
console.log('  Other shop   other-shop@local.test   ADMIN         separate tenant, must see none of the above');
console.log(`\n  Password for all four: ${PASSWORD}`);
console.log(`\n  ${created.length} products, 2 customers, 1 supplier, 6 sales, 1 expense.`);
await prisma.$disconnect();
