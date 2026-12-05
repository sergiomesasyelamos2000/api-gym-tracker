/**
 * Local one-shot: GIF (giftUrl) → PNG → Cloudinary → exercise_entity.imageUrl
 *
 * Usage:
 *   node scripts/backfill-exercise-static-images.js
 *   node scripts/backfill-exercise-static-images.js --limit=50
 *   node scripts/backfill-exercise-static-images.js --concurrency=4
 *   node scripts/backfill-exercise-static-images.js --priority-only
 */
require('dotenv').config({ quiet: true });
const { Client } = require('pg');
const sharp = require('sharp');
const { v2: cloudinary } = require('cloudinary');

const PRIORITY_IDS = [
  // Push / Pull / Legs seed set
  'ae0222b2-4d6e-4f55-8d82-9dbeaf03ae84',
  'f2f33f74-0505-4363-afba-635f762ae81c',
  '3e568f39-8bbe-4b71-997d-19bab5ac7c3b',
  '61b7d823-9247-4f1e-b3fe-e3d014b6a849',
  '9b5bc506-9362-4b36-a5e9-41352a63cca0',
  '0d92ac16-220f-41b9-84b9-d8f0270dd1a5',
  '4b0e585a-9c71-4d6d-8784-946f1dc46f42',
  '60ce3e97-a6e8-40c8-9365-9f85e25a108b',
  'e1f6ce1a-1449-42bc-a1d3-4ddc5a77b7b3',
  '23dd583e-f6f6-4eba-b45e-52a646969edd',
  '600c6d92-1678-42bc-a5bc-7babbbe0b9d2',
  'ea681a53-4755-46b4-aa6e-b942d4e28d62',
  '30b7a451-fbc6-4c11-a56e-df6d49197cb8',
  '2fefc474-0855-4ff1-98b2-96e6e7cddbd6',
  '313d13dc-4b2d-44e9-94d4-6d79c145a30d',
];

function parseArgs(argv) {
  const out = { limit: null, concurrency: 4, priorityOnly: false };
  for (const arg of argv) {
    if (arg === '--priority-only') out.priorityOnly = true;
    else if (arg.startsWith('--limit=')) out.limit = Number(arg.slice(8));
    else if (arg.startsWith('--concurrency='))
      out.concurrency = Math.max(1, Number(arg.slice(14)) || 4);
  }
  return out;
}

function needsBackfill(imageUrl) {
  if (!imageUrl || !String(imageUrl).trim()) return true;
  const lower = String(imageUrl).trim().toLowerCase();
  if (lower.startsWith('data:image/gif')) return true;
  if (/\.gif(\?|#|$)/i.test(lower)) return true;
  if (lower.startsWith('data:image')) return true;
  if (lower.length > 200 && !lower.includes('://')) return true;
  return false;
}

/** Local catalog often has dead v1.cdn host; static.exercisedb.dev still serves media. */
function normalizeGiftUrl(giftUrl) {
  return giftUrl
    .trim()
    .replace(/^https?:\/\/v1\.cdn\.exercisedb\.dev/i, 'https://static.exercisedb.dev')
    .replace(/^https?:\/\/v2\.cdn\.exercisedb\.dev/i, 'https://static.exercisedb.dev');
}

async function downloadPng(giftUrl) {
  const url = normalizeGiftUrl(giftUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const buf = Buffer.from(await res.arrayBuffer());
    return sharp(buf)
      .png()
      .resize(400, 400, { fit: 'inside', withoutEnlargement: true })
      .toBuffer();
  } finally {
    clearTimeout(timer);
  }
}

async function uploadToCloudinary(pngBuffer, exerciseId) {
  const dataUri = `data:image/png;base64,${pngBuffer.toString('base64')}`;
  const result = await cloudinary.uploader.upload(dataUri, {
    folder: 'exercises/static',
    resource_type: 'image',
    public_id: exerciseId,
    overwrite: true,
    transformation: [
      { width: 800, height: 800, crop: 'limit' },
      { quality: 'auto' },
      { fetch_format: 'auto' },
    ],
  });
  return result.secure_url;
}

async function mapPool(items, concurrency, fn) {
  let index = 0;
  const results = {
    updated: 0,
    failed: 0,
    errors: [],
  };

  async function worker() {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      const n = index;
      try {
        await fn(current, n);
        results.updated += 1;
      } catch (error) {
        results.failed += 1;
        const msg = error instanceof Error ? error.message : String(error);
        results.errors.push({ id: current.id, name: current.name, msg });
        console.warn(`  FAIL [${n}/${items.length}] ${current.name}: ${msg}`);
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker()),
  );
  return results;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (
    !process.env.CLOUDINARY_CLOUD_NAME ||
    !process.env.CLOUDINARY_API_KEY ||
    !process.env.CLOUDINARY_API_SECRET
  ) {
    throw new Error('Missing CLOUDINARY_* env vars');
  }

  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });

  const client = new Client({
    host: process.env.DATABASE_HOST || 'localhost',
    port: Number(process.env.DATABASE_PORT || 5432),
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
    database: process.env.DATABASE_NAME,
    ssl: false,
  });
  await client.connect();

  const { rows } = await client.query(
    `SELECT id, name, "giftUrl", "imageUrl"
     FROM exercise_entity
     WHERE "giftUrl" IS NOT NULL AND TRIM("giftUrl") <> ''
     ORDER BY id ASC`,
  );

  let candidates = rows.filter((r) => needsBackfill(r.imageUrl));

  // Priority first
  const prioritySet = new Set(PRIORITY_IDS);
  candidates.sort((a, b) => {
    const ap = prioritySet.has(a.id) ? 0 : 1;
    const bp = prioritySet.has(b.id) ? 0 : 1;
    if (ap !== bp) return ap - bp;
    return a.id.localeCompare(b.id);
  });

  if (args.priorityOnly) {
    candidates = candidates.filter((r) => prioritySet.has(r.id));
  }
  if (args.limit && args.limit > 0) {
    candidates = candidates.slice(0, args.limit);
  }

  console.log(
    `Candidates: ${candidates.length} (concurrency=${args.concurrency})`,
  );
  if (candidates.length === 0) {
    await client.end();
    return;
  }

  const started = Date.now();
  const results = await mapPool(
    candidates,
    args.concurrency,
    async (exercise, n) => {
      const png = await downloadPng(exercise.giftUrl.trim());
      const url = await uploadToCloudinary(png, exercise.id);
      await client.query(
        'UPDATE exercise_entity SET "imageUrl" = $1 WHERE id = $2',
        [url, exercise.id],
      );
      if (n % 25 === 0 || n === candidates.length || prioritySet.has(exercise.id)) {
        const elapsed = ((Date.now() - started) / 1000).toFixed(1);
        console.log(
          `  OK [${n}/${candidates.length}] ${exercise.name} (${elapsed}s)`,
        );
      }
    },
  );

  await client.end();

  const stats = await (async () => {
    const c = new Client({
      host: process.env.DATABASE_HOST || 'localhost',
      port: Number(process.env.DATABASE_PORT || 5432),
      user: process.env.DATABASE_USER,
      password: process.env.DATABASE_PASSWORD,
      database: process.env.DATABASE_NAME,
      ssl: false,
    });
    await c.connect();
    const r = await c.query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE "imageUrl" ILIKE '%cloudinary%')::int AS cloudinary_img,
        COUNT(*) FILTER (WHERE "imageUrl" IS NULL OR "imageUrl" = '')::int AS empty_img
      FROM exercise_entity`);
    await c.end();
    return r.rows[0];
  })();

  console.log('\nDone', {
    updated: results.updated,
    failed: results.failed,
    seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
    db: stats,
  });

  if (results.failed > 0) {
    console.log('First failures:', results.errors.slice(0, 10));
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
