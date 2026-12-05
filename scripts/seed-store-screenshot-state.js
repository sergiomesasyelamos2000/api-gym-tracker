/**
 * Store-screenshot prep: Premium subscription + realistic food diary for today.
 *
 * Usage:
 *   node scripts/seed-store-screenshot-state.js
 *   node scripts/seed-store-screenshot-state.js mesasyelamos@gmail.com
 */
require('dotenv').config({ quiet: true });
const { randomUUID } = require('crypto');
const { Client } = require('pg');

const EMAIL = (process.argv[2] || 'mesasyelamos@gmail.com').toLowerCase();

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Realistic Spanish-friendly day near a bulk goal without looking empty. */
function buildMeals() {
  return [
    {
      mealType: 'breakfast',
      items: [
        {
          productCode: 'store-oats',
          productName: 'Avena con leche',
          quantity: 250,
          unit: 'gram',
          calories: 420,
          protein: 18,
          carbs: 58,
          fat: 12,
        },
        {
          productCode: 'store-banana',
          productName: 'Plátano',
          quantity: 120,
          unit: 'gram',
          calories: 105,
          protein: 1,
          carbs: 27,
          fat: 0,
        },
        {
          productCode: 'store-eggs',
          productName: 'Huevos revueltos',
          quantity: 150,
          unit: 'gram',
          calories: 220,
          protein: 18,
          carbs: 2,
          fat: 16,
        },
      ],
    },
    {
      mealType: 'lunch',
      items: [
        {
          productCode: 'store-chicken-rice',
          productName: 'Pollo con arroz',
          quantity: 450,
          unit: 'gram',
          calories: 780,
          protein: 62,
          carbs: 78,
          fat: 18,
        },
        {
          productCode: 'store-salad',
          productName: 'Ensalada mixta',
          quantity: 200,
          unit: 'gram',
          calories: 90,
          protein: 3,
          carbs: 10,
          fat: 4,
        },
        {
          productCode: 'store-yogurt',
          productName: 'Yogur griego',
          quantity: 170,
          unit: 'gram',
          calories: 160,
          protein: 17,
          carbs: 8,
          fat: 5,
        },
      ],
    },
    {
      mealType: 'snack',
      items: [
        {
          productCode: 'store-whey',
          productName: 'Batido de proteína',
          quantity: 300,
          unit: 'ml',
          calories: 180,
          protein: 30,
          carbs: 8,
          fat: 2,
        },
        {
          productCode: 'store-almonds',
          productName: 'Almendras',
          quantity: 30,
          unit: 'gram',
          calories: 180,
          protein: 6,
          carbs: 6,
          fat: 15,
        },
      ],
    },
    {
      mealType: 'dinner',
      items: [
        {
          productCode: 'store-salmon',
          productName: 'Salmón a la plancha',
          quantity: 200,
          unit: 'gram',
          calories: 360,
          protein: 40,
          carbs: 0,
          fat: 22,
        },
        {
          productCode: 'store-potato',
          productName: 'Patata al horno',
          quantity: 250,
          unit: 'gram',
          calories: 220,
          protein: 5,
          carbs: 48,
          fat: 0,
        },
        {
          productCode: 'store-veg',
          productName: 'Verduras salteadas',
          quantity: 180,
          unit: 'gram',
          calories: 110,
          protein: 4,
          carbs: 12,
          fat: 5,
        },
      ],
    },
  ];
}

async function ensurePremium(client, userId) {
  const existing = await client.query(
    'SELECT id, plan, status FROM subscriptions WHERE "userId" = $1',
    [userId],
  );

  if (!existing.rows[0]) {
    await client.query(
      `INSERT INTO subscriptions
        (id, "userId", plan, status, "currentPeriodStart", "cancelAtPeriodEnd", price, currency, "createdAt", "updatedAt")
       VALUES ($1, $2, 'lifetime', 'active', NOW(), false, 0, 'eur', NOW(), NOW())`,
      [randomUUID(), userId],
    );
    console.log('Created lifetime subscription');
    return;
  }

  await client.query(
    `UPDATE subscriptions
     SET plan = 'lifetime',
         status = 'active',
         "cancelAtPeriodEnd" = false,
         "canceledAt" = NULL,
         "currentPeriodEnd" = NULL,
         "currentPeriodStart" = NOW(),
         "updatedAt" = NOW()
     WHERE "userId" = $1`,
    [userId],
  );
  console.log(
    `Updated subscription ${existing.rows[0].plan}/${existing.rows[0].status} → lifetime/active`,
  );
}

async function seedDiary(client, userId, date) {
  await client.query(
    'DELETE FROM food_entries WHERE "userId" = $1 AND date = $2',
    [userId, date],
  );

  let totalCal = 0;
  let totalP = 0;
  let totalC = 0;
  let totalF = 0;
  let count = 0;

  for (const meal of buildMeals()) {
    for (const item of meal.items) {
      await client.query(
        `INSERT INTO food_entries
          (id, "userId", "productCode", "productName", date, "mealType",
           quantity, unit, calories, protein, carbs, fat, "createdAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())`,
        [
          randomUUID(),
          userId,
          item.productCode,
          item.productName,
          date,
          meal.mealType,
          item.quantity,
          item.unit,
          item.calories,
          item.protein,
          item.carbs,
          item.fat,
        ],
      );
      totalCal += item.calories;
      totalP += item.protein;
      totalC += item.carbs;
      totalF += item.fat;
      count += 1;
    }
  }

  console.log(
    `Seeded ${count} food entries for ${date}: ${totalCal} kcal / P${totalP} C${totalC} F${totalF}`,
  );
}

async function main() {
  const client = new Client({
    host: process.env.DATABASE_HOST || 'localhost',
    port: Number(process.env.DATABASE_PORT || 5432),
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
    database: process.env.DATABASE_NAME,
    ssl: false,
  });

  await client.connect();
  try {
    const userRes = await client.query(
      'SELECT id, email, name FROM users WHERE LOWER(email) = $1',
      [EMAIL],
    );
    if (!userRes.rows[0]) {
      throw new Error(`User not found: ${EMAIL}`);
    }
    const user = userRes.rows[0];
    console.log(`User: ${user.name} <${user.email}> (${user.id})`);

    await ensurePremium(client, user.id);
    await seedDiary(client, user.id, todayISO());
    console.log('Store screenshot state ready.');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
