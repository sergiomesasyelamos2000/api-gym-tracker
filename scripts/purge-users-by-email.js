/**
 * One-shot GDPR-style purge by email (mirrors AuthService.purgeUserOwnedRows).
 * Usage:
 *   node scripts/purge-users-by-email.js
 *   node scripts/purge-users-by-email.js --url
 *   node scripts/purge-users-by-email.js --dry-run
 */
require('dotenv').config();
const { Client } = require('pg');

const emails = [
  'evofit.support@gmail.com',
  'mesasyelamosplay@gmail.com',
].map((e) => e.toLowerCase());

const useUrl = process.argv.includes('--url');
const dryRun = process.argv.includes('--dry-run');

async function purgeUser(client, userId) {
  await client.query('BEGIN');
  try {
    await client.query('DELETE FROM favorite_products WHERE "userId" = $1', [userId]);
    await client.query('DELETE FROM shopping_list_items WHERE "userId" = $1', [userId]);
    await client.query('DELETE FROM custom_meals WHERE "userId" = $1', [userId]);
    await client.query('DELETE FROM custom_products WHERE "userId" = $1', [userId]);
    await client.query('DELETE FROM food_entries WHERE "userId" = $1', [userId]);
    await client.query('DELETE FROM user_nutrition_profiles WHERE "userId" = $1', [userId]);
    await client.query('DELETE FROM nutrition_plans WHERE "userId" = $1', [userId]);

    const routines = await client.query(
      'SELECT id FROM routine_entity WHERE "userId" = $1',
      [userId],
    );
    const routineIds = routines.rows.map((row) => row.id);

    if (routineIds.length > 0) {
      await client.query(
        `DELETE FROM sets WHERE "routineExerciseId" IN (
           SELECT re.id FROM routine_exercise_entity re
           WHERE re."routineId" = ANY($1::uuid[])
         )`,
        [routineIds],
      );
      await client.query(
        'DELETE FROM routine_exercise_entity WHERE "routineId" = ANY($1::uuid[])',
        [routineIds],
      );
      await client.query(
        'DELETE FROM routine_session_entity WHERE "routineId" = ANY($1::uuid[])',
        [routineIds],
      );
      await client.query('DELETE FROM routine_entity WHERE "userId" = $1', [userId]);
    }

    await client.query('DELETE FROM routine_folder_entity WHERE "userId" = $1', [userId]);
    await client.query('DELETE FROM subscriptions WHERE "userId" = $1', [userId]);
    await client.query('DELETE FROM users WHERE id = $1', [userId]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

(async () => {
  if (useUrl) {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  }

  const client = useUrl
    ? new Client({
        connectionString: (process.env.DATABASE_URL || '').replace(
          /[?&]sslmode=[^&]*/g,
          '',
        ),
        ssl: { rejectUnauthorized: false },
      })
    : new Client({
        host: process.env.DATABASE_HOST || 'localhost',
        port: Number(process.env.DATABASE_PORT || 5432),
        user: process.env.DATABASE_USER,
        password: process.env.DATABASE_PASSWORD,
        database: process.env.DATABASE_NAME,
        ssl: false,
      });

  await client.connect();
  console.log('TARGET', useUrl ? 'DATABASE_URL' : 'local discrete', dryRun ? '(dry-run)' : '');

  const users = await client.query(
    `SELECT id, email, name, "createdAt"
     FROM users
     WHERE lower(email) = ANY($1)
        OR lower(COALESCE("pendingEmail", '')) = ANY($1)`,
    [emails],
  );
  console.log('FOUND_USERS', users.rows);

  const pending = await client.query(
    `SELECT id, email FROM pending_registrations WHERE lower(email) = ANY($1)`,
    [emails],
  );
  console.log('FOUND_PENDING', pending.rows);

  if (dryRun) {
    await client.end();
    return;
  }

  for (const user of users.rows) {
    console.log('PURGING', user.email, user.id);
    await purgeUser(client, user.id);
    console.log('PURGED', user.email);
  }

  if (pending.rows.length > 0) {
    const result = await client.query(
      `DELETE FROM pending_registrations WHERE lower(email) = ANY($1) RETURNING id, email`,
      [emails],
    );
    console.log('DELETED_PENDING', result.rows);
  }

  const remainingUsers = await client.query(
    `SELECT id, email FROM users
     WHERE lower(email) = ANY($1)
        OR lower(COALESCE("pendingEmail", '')) = ANY($1)`,
    [emails],
  );
  const remainingPending = await client.query(
    `SELECT id, email FROM pending_registrations WHERE lower(email) = ANY($1)`,
    [emails],
  );
  console.log('REMAINING_USERS', remainingUsers.rows);
  console.log('REMAINING_PENDING', remainingPending.rows);

  await client.end();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
