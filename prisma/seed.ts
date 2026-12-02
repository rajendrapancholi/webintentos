import 'dotenv/config';
import { db } from '../src/lib/db';

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(42);
const pick = <T>(list: readonly T[]) => list[Math.floor(rng() * list.length)];

const DAY = 86_400_000;
const rupees = (n: number) => n * 100;

type ProductSeed = {
  sku: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  rating: number;
  specs: Record<string, string>;
};

const PRODUCTS: ProductSeed[] = [
  {
    sku: 'LAP-AST-14',
    name: 'Aster 14',
    category: 'Laptops',
    price: 54999,
    stock: 24,
    rating: 4.3,
    specs: {
      Display: '14" FHD',
      Processor: 'Core i5',
      RAM: '16 GB',
      Storage: '512 GB SSD',
      Battery: '12 h',
      Weight: '1.3 kg',
    },
  },
  {
    sku: 'LAP-AST-16P',
    name: 'Aster 16 Pro',
    category: 'Laptops',
    price: 89999,
    stock: 9,
    rating: 4.5,
    specs: {
      Display: '16" QHD',
      Processor: 'Core i7',
      RAM: '32 GB',
      Storage: '1 TB SSD',
      Battery: '10 h',
      Weight: '1.9 kg',
    },
  },
  {
    sku: 'LAP-NMB-AIR',
    name: 'Nimbus Air',
    category: 'Laptops',
    price: 72499,
    stock: 15,
    rating: 4.6,
    specs: {
      Display: '13.6" 2.5K',
      Processor: 'Octa-core ARM',
      RAM: '16 GB',
      Storage: '512 GB SSD',
      Battery: '18 h',
      Weight: '1.2 kg',
    },
  },
  {
    sku: 'LAP-VTX-STU',
    name: 'Vertex Studio',
    category: 'Laptops',
    price: 124999,
    stock: 3,
    rating: 4.4,
    specs: {
      Display: '16" 4K OLED',
      Processor: 'Core i9',
      RAM: '64 GB',
      Storage: '2 TB SSD',
      Battery: '8 h',
      Weight: '2.1 kg',
    },
  },
  {
    sku: 'HP-ECH-ANC',
    name: 'Echo Beat ANC',
    category: 'Headphones',
    price: 12999,
    stock: 60,
    rating: 4.4,
    specs: {
      Type: 'Over-ear',
      'Noise cancellation': 'Active',
      Battery: '30 h',
      Bluetooth: '5.3',
      Weight: '250 g',
    },
  },
  {
    sku: 'HP-ECH-LTE',
    name: 'Echo Beat Lite',
    category: 'Headphones',
    price: 6499,
    stock: 85,
    rating: 4.1,
    specs: {
      Type: 'On-ear',
      'Noise cancellation': 'None',
      Battery: '40 h',
      Bluetooth: '5.2',
      Weight: '180 g',
    },
  },
  {
    sku: 'HP-PLS-STU',
    name: 'Pulse Studio',
    category: 'Headphones',
    price: 18999,
    stock: 22,
    rating: 4.7,
    specs: {
      Type: 'Over-ear',
      'Noise cancellation': 'Active (adaptive)',
      Battery: '35 h',
      Bluetooth: '5.3',
      Weight: '290 g',
    },
  },
  {
    sku: 'HP-PLS-GO',
    name: 'Pulse Go',
    category: 'Headphones',
    price: 3999,
    stock: 140,
    rating: 4.2,
    specs: {
      Type: 'In-ear',
      'Noise cancellation': 'Passive',
      Battery: '20 h',
      Bluetooth: '5.1',
      Weight: '55 g',
    },
  },
];

const CUSTOMERS = [
  'Ananya Iyer',
  'Vikram Nair',
  'Priya Menon',
  'Arjun Reddy',
  'Sneha Kulkarni',
  'Karan Malhotra',
  'Divya Pillai',
  'Rahul Bose',
  'Meera Joshi',
  'Aditya Rao',
  'Ishita Sen',
  'Nikhil Gupta',
];

const FAILURES = {
  INSUFFICIENT_FUNDS: 'Insufficient funds',
  CARD_DECLINED: 'Card declined by issuer',
  '3DS_TIMEOUT': 'Authentication timed out',
} as const;

type LogRow = {
  level: 'INFO' | 'WARN' | 'ERROR';
  code: string | null;
  message: string;
  createdAt: Date;
};

const ORDER_COUNT = 45;
const DEMO_FAILED_INDEX = 41;

async function main() {
  const now = Date.now();
  const orm = db.orm.public;

  await orm.AuditEvent.where({}).deleteAndCount();
  await orm.Approval.where({}).deleteAndCount();
  await orm.Workflow.where({}).deleteAndCount();
  await orm.Report.where({}).deleteAndCount();
  await orm.Setting.where({}).deleteAndCount();
  await orm.GatewayLog.where({}).deleteAndCount();
  await orm.Payment.where({}).deleteAndCount();
  await orm.OrderItem.where({}).deleteAndCount();
  await orm.Order.where({}).deleteAndCount();
  await orm.Product.where({}).deleteAndCount();
  await orm.User.where({}).deleteAndCount();

  await orm.User.createAll([
    { name: 'Aarav Sharma', email: 'admin@webintentos.dev', role: 'ADMIN' },
    { name: 'Neha Verma', email: 'support@webintentos.dev', role: 'SUPPORT' },
    { name: 'Rohan Das', email: 'viewer@webintentos.dev', role: 'VIEWER' },
  ]);

  const products = await orm.Product.select('id', 'pricePaise').createAll(
    PRODUCTS.map(({ price, ...p }) => ({
      ...p,
      pricePaise: rupees(price),
    })),
  );

  let failedCount = 0;
  let refundedCount = 0;

  for (let i = 0; i < ORDER_COUNT; i++) {
    const createdAt = new Date(
      now - (ORDER_COUNT - 1 - i) * 1.7 * DAY - rng() * 0.5 * DAY,
    );
    const ageDays = (now - createdAt.getTime()) / DAY;

    const items = Array.from({ length: 1 + Math.floor(rng() * 3) }, () => {
      const product = pick(products);
      return {
        productId: product.id,
        quantity: 1 + Math.floor(rng() * 2),
        unitPricePaise: product.pricePaise,
      };
    });
    const totalPaise = items.reduce(
      (sum, it) => sum + it.quantity * it.unitPricePaise,
      0,
    );

    const isDemoFailure = i === DEMO_FAILED_INDEX;
    const failed = isDemoFailure || i % 11 === 5;
    const refunded = !failed && i !== 43 && i % 13 === 7;

    const failureCode = failed
      ? isDemoFailure
        ? '3DS_TIMEOUT'
        : (['INSUFFICIENT_FUNDS', 'CARD_DECLINED'] as const)[failedCount++ % 2]
      : null;

    const orderStatus = failed
      ? 'PAYMENT_FAILED'
      : refunded
        ? 'REFUNDED'
        : ageDays > 14
          ? 'DELIVERED'
          : ageDays > 5
            ? 'SHIPPED'
            : 'PAID';
    const paymentStatus = failed
      ? 'FAILED'
      : refunded
        ? 'REFUNDED'
        : 'CAPTURED';
    if (refunded) refundedCount++;

    const t = (offsetSec: number) =>
      new Date(createdAt.getTime() + offsetSec * 1000);

    const logs: LogRow[] = isDemoFailure
      ? [
          {
            level: 'INFO',
            code: null,
            message: 'Payment initiated via card',
            createdAt: t(0),
          },
          {
            level: 'INFO',
            code: null,
            message: '3-D Secure challenge sent to issuer bank',
            createdAt: t(2),
          },
          {
            level: 'WARN',
            code: '3DS_CHALLENGE_PENDING',
            message: 'No response from issuer after 20s',
            createdAt: t(22),
          },
          {
            level: 'ERROR',
            code: '3DS_TIMEOUT',
            message:
              'Issuer did not complete 3-D Secure within 30s; transaction aborted',
            createdAt: t(32),
          },
        ]
      : failed && failureCode
        ? [
            {
              level: 'INFO',
              code: null,
              message: 'Payment initiated',
              createdAt: t(0),
            },
            {
              level: 'ERROR',
              code: failureCode,
              message: FAILURES[failureCode],
              createdAt: t(3),
            },
          ]
        : [
            {
              level: 'INFO',
              code: null,
              message: 'Payment initiated',
              createdAt: t(0),
            },
            {
              level: 'INFO',
              code: null,
              message: 'Authorized by issuer',
              createdAt: t(2),
            },
            {
              level: 'INFO',
              code: null,
              message: 'Payment captured',
              createdAt: t(4),
            },
            ...(refunded
              ? [
                  {
                    level: 'INFO' as const,
                    code: null,
                    message: 'Refund processed',
                    createdAt: t(86_400),
                  },
                ]
              : []),
          ];

    // Prisma 8: $transaction / nested `create: {}` -> db.transaction + tx.orm.*
    // One order = order + items + payment + logs, all-or-nothing.
    await db.transaction(async (tx) => {
      const order = await tx.orm.public.Order.create({
        number: `ORD-${2001 + i}`,
        customerName: pick(CUSTOMERS),
        status: orderStatus,
        totalPaise,
        createdAt,
        // nested write on a list relation uses a callback in Prisma 8
        items: (p) => p.create(items),
      });

      const payment = await tx.orm.public.Payment.create({
        orderId: order.id,
        reference: `PAY-${1001 + i}`,
        amountPaise: totalPaise,
        refundedPaise: refunded ? totalPaise : 0,
        status: paymentStatus,
        method:
          failureCode === '3DS_TIMEOUT'
            ? 'CARD'
            : pick(['UPI', 'CARD', 'NETBANKING'] as const),
        failureCode,
        failureReason: failureCode ? FAILURES[failureCode] : null,
        createdAt: t(30),
      });

      await tx.orm.public.GatewayLog.createAll(
        logs.map((l) => ({ ...l, paymentId: payment.id })),
      );
    });
  }

  console.log(
    `Seeded: 3 users, ${PRODUCTS.length} products, ${ORDER_COUNT} orders`,
  );
  console.log(`  failed payments: ${failedCount + 1} (demo: PAY-1042)`);
  console.log(`  refunded payments: ${refundedCount}`);
  console.log('  refund demo target: PAY-1044 (captured)');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.close());
