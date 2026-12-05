/**
 * One-shot local seed: Replace user routines with realistic PPL + session history.
 *
 * Usage:
 *   node scripts/seed-ppl-routines-for-user.js
 *   node scripts/seed-ppl-routines-for-user.js mesasyelamos@gmail.com
 */
require('dotenv').config({ quiet: true });
const { randomUUID } = require('crypto');
const { Client } = require('pg');

const EMAIL = (process.argv[2] || 'mesasyelamos@gmail.com').toLowerCase();

/** Prefer exact name match from local catalog. */
const EX = {
  bench: { id: 'ae0222b2-4d6e-4f55-8d82-9dbeaf03ae84', name: 'Barbell bench press' },
  inclineDb: {
    id: 'f2f33f74-0505-4363-afba-635f762ae81c',
    name: 'Dumbbell incline bench press',
  },
  ohp: {
    id: '3e568f39-8bbe-4b71-997d-19bab5ac7c3b',
    name: 'Barbell seated overhead press',
  },
  lateral: {
    id: '61b7d823-9247-4f1e-b3fe-e3d014b6a849',
    name: 'Dumbbell lateral raise',
  },
  pushdown: {
    id: '9b5bc506-9362-4b36-a5e9-41352a63cca0',
    name: 'Cable pushdown',
  },
  pullup: { id: '0d92ac16-220f-41b9-84b9-d8f0270dd1a5', name: 'Pull-up' },
  row: { id: '4b0e585a-9c71-4d6d-8784-946f1dc46f42', name: 'Barbell bent over row' },
  rdl: {
    id: '60ce3e97-a6e8-40c8-9365-9f85e25a108b',
    name: 'Barbell romanian deadlift',
  },
  rearDelt: {
    id: 'e1f6ce1a-1449-42bc-a1d3-4ddc5a77b7b3',
    name: 'Cable rear delt row (with rope)',
  },
  hammer: {
    id: '23dd583e-f6f6-4eba-b45e-52a646969edd',
    name: 'Dumbbell hammer curl',
  },
  squat: { id: '600c6d92-1678-42bc-a5bc-7babbbe0b9d2', name: 'Barbell full squat' },
  legPress: {
    id: 'ea681a53-4755-46b4-aa6e-b942d4e28d62',
    name: 'Sled 45° leg press',
  },
  lunge: { id: '30b7a451-fbc6-4c11-a56e-df6d49197cb8', name: 'Dumbbell lunge' },
  gluteBridge: {
    id: '2fefc474-0855-4ff1-98b2-96e6e7cddbd6',
    name: 'Barbell glute bridge',
  },
  calf: {
    id: '313d13dc-4b2d-44e9-94d4-6d79c145a30d',
    name: 'Barbell seated calf raise',
  },
};

function sets(specs) {
  return specs.map((s, i) => ({
    order: i + 1,
    weight: s.w,
    reps: s.r,
    setType: s.type || 'normal',
    completed: false,
  }));
}

function working(weight, reps, count, warmup) {
  const out = [];
  if (warmup) {
    out.push({ w: warmup.w, r: warmup.r, type: 'warmup' });
  }
  for (let i = 0; i < count; i++) {
    out.push({ w: weight, r: reps });
  }
  return sets(out);
}

function buildRoutines() {
  return [
    {
      title: 'Push',
      sortOrder: 0,
      exercises: [
        {
          ...EX.bench,
          restSeconds: '120',
          order: 1,
          sets: working(70, 8, 3, { w: 40, r: 10 }),
        },
        {
          ...EX.inclineDb,
          restSeconds: '90',
          order: 2,
          sets: working(28, 10, 3),
        },
        {
          ...EX.ohp,
          restSeconds: '120',
          order: 3,
          sets: working(40, 8, 3, { w: 20, r: 10 }),
        },
        {
          ...EX.lateral,
          restSeconds: '60',
          order: 4,
          sets: working(12, 12, 3),
        },
        {
          ...EX.pushdown,
          restSeconds: '60',
          order: 5,
          sets: working(35, 12, 3),
        },
      ],
    },
    {
      title: 'Pull',
      sortOrder: 1,
      exercises: [
        {
          ...EX.pullup,
          restSeconds: '120',
          order: 1,
          sets: working(0, 8, 3),
        },
        {
          ...EX.row,
          restSeconds: '120',
          order: 2,
          sets: working(70, 8, 3, { w: 40, r: 10 }),
        },
        {
          ...EX.rdl,
          restSeconds: '120',
          order: 3,
          sets: working(100, 8, 3, { w: 60, r: 8 }),
        },
        {
          ...EX.rearDelt,
          restSeconds: '60',
          order: 4,
          sets: working(25, 15, 3),
        },
        {
          ...EX.hammer,
          restSeconds: '60',
          order: 5,
          sets: working(16, 10, 3),
        },
      ],
    },
    {
      title: 'Legs',
      sortOrder: 2,
      exercises: [
        {
          ...EX.squat,
          restSeconds: '180',
          order: 1,
          sets: working(100, 6, 3, { w: 60, r: 8 }),
        },
        {
          ...EX.legPress,
          restSeconds: '120',
          order: 2,
          sets: working(180, 10, 3),
        },
        {
          ...EX.lunge,
          restSeconds: '90',
          order: 3,
          sets: working(20, 10, 3),
        },
        {
          ...EX.gluteBridge,
          restSeconds: '90',
          order: 4,
          sets: working(80, 10, 3),
        },
        {
          ...EX.calf,
          restSeconds: '60',
          order: 5,
          sets: working(60, 12, 4),
        },
      ],
    },
  ];
}

function daysAgo(n, hour = 18, minute = 30) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(hour, minute, 0, 0);
  return d;
}

function varyWeight(base, delta) {
  return Math.round((base + delta) * 2) / 2;
}

function sessionFromTemplate(routine, weightDelta, extras = {}) {
  const exercises = routine.exercises.map((ex) => {
    const completedSets = ex.sets
      .filter((s) => s.setType !== 'warmup' || true)
      .map((s) => ({
        weight: s.weight === 0 ? 0 : varyWeight(s.weight, weightDelta),
        reps: s.reps,
        completed: true,
        setType: s.setType,
      }));
    return {
      exerciseId: ex.id,
      name: ex.name,
      restSeconds: ex.restSeconds,
      sets: completedSets,
    };
  });

  let completedSets = 0;
  let totalWeight = 0;
  for (const ex of exercises) {
    for (const s of ex.sets) {
      if (s.completed) {
        completedSets += 1;
        totalWeight += (s.weight || 0) * (s.reps || 0);
      }
    }
  }

  return {
    exercises,
    totalTime: extras.totalTime ?? 3600 + Math.round(Math.random() * 900),
    totalWeight: Math.round(totalWeight),
    completedSets,
    caloriesBurned: extras.calories ?? 380 + Math.round(Math.random() * 120),
    healthMetricsSource: 'met_estimate',
    createdAt: extras.createdAt,
  };
}

async function deleteUserRoutines(client, userId) {
  const routines = await client.query(
    'SELECT id FROM routine_entity WHERE "userId" = $1',
    [userId],
  );
  const routineIds = routines.rows.map((r) => r.id);
  if (routineIds.length === 0) return 0;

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
  return routineIds.length;
}

async function insertRoutine(client, userId, routine) {
  const routineId = randomUUID();
  await client.query(
    `INSERT INTO routine_entity
      (id, title, "totalTime", "sortOrder", "folderId", "userId", "createdAt", "updatedAt")
     VALUES ($1, $2, 0, $3, NULL, $4, NOW(), NOW())`,
    [routineId, routine.title, routine.sortOrder, userId],
  );

  const withIds = [];
  for (const ex of routine.exercises) {
    const reId = randomUUID();
    await client.query(
      `INSERT INTO routine_exercise_entity
        (id, notes, "restSeconds", "weightUnit", "repsType", "order", "supersetWith", "exerciseId", "routineId")
       VALUES ($1, '[]'::jsonb, $2, 'kg', 'reps', $3, NULL, $4, $5)`,
      [reId, ex.restSeconds, ex.order, ex.id, routineId],
    );

    for (const s of ex.sets) {
      await client.query(
        `INSERT INTO sets
          (id, "order", weight, reps, completed, "routineExerciseId", "weightUnit", "repsType", "setType")
         VALUES ($1, $2, $3, $4, false, $5, 'kg', 'reps', $6)`,
        [randomUUID(), s.order, s.weight, s.reps, reId, s.setType],
      );
    }

    withIds.push({ ...ex, routineExerciseId: reId });
  }

  return { id: routineId, title: routine.title, exercises: withIds };
}

async function insertSession(client, routineId, session) {
  const id = randomUUID();
  await client.query(
    `INSERT INTO routine_session_entity
      (id, "routineId", exercises, "totalTime", "totalWeight", "completedSets",
       "caloriesBurned", "healthMetricsSource", "createdAt")
     VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      routineId,
      JSON.stringify(session.exercises),
      session.totalTime,
      session.totalWeight,
      session.completedSets,
      session.caloriesBurned,
      session.healthMetricsSource,
      session.createdAt,
    ],
  );
  return id;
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

    // Verify all exercise IDs exist
    const ids = Object.values(EX).map((e) => e.id);
    const found = await client.query(
      'SELECT id, name FROM exercise_entity WHERE id = ANY($1::uuid[])',
      [ids],
    );
    if (found.rows.length !== ids.length) {
      const have = new Set(found.rows.map((r) => r.id));
      const missing = Object.entries(EX)
        .filter(([, e]) => !have.has(e.id))
        .map(([k, e]) => `${k}=${e.name}`);
      throw new Error(`Missing exercises in catalog: ${missing.join(', ')}`);
    }

    await client.query('BEGIN');

    const deleted = await deleteUserRoutines(client, user.id);
    console.log(`Deleted ${deleted} existing routine(s)`);

    const templates = buildRoutines();
    const created = [];
    for (const tmpl of templates) {
      const r = await insertRoutine(client, user.id, tmpl);
      created.push(r);
      console.log(`Created routine: ${r.title} (${r.id})`);
    }

    const byTitle = Object.fromEntries(created.map((r) => [r.title, r]));

    // ~2 weeks: Push/Pull/Legs cycling, 8 sessions
    const schedule = [
      { title: 'Push', daysAgo: 13, delta: -2.5, hour: 18 },
      { title: 'Pull', daysAgo: 11, delta: -2.5, hour: 19 },
      { title: 'Legs', daysAgo: 9, delta: 0, hour: 10 },
      { title: 'Push', daysAgo: 7, delta: 0, hour: 18 },
      { title: 'Pull', daysAgo: 5, delta: 0, hour: 19 },
      { title: 'Legs', daysAgo: 3, delta: 2.5, hour: 11 },
      { title: 'Push', daysAgo: 2, delta: 2.5, hour: 18 },
      { title: 'Pull', daysAgo: 1, delta: 2.5, hour: 19 },
    ];

    let sessionCount = 0;
    for (const item of schedule) {
      const routine = byTitle[item.title];
      const session = sessionFromTemplate(routine, item.delta, {
        createdAt: daysAgo(item.daysAgo, item.hour, 30),
      });
      await insertSession(client, routine.id, session);
      sessionCount += 1;
      console.log(
        `  Session ${sessionCount}: ${item.title} (−${item.daysAgo}d) ` +
          `${session.completedSets} sets · ${session.totalWeight} kg·reps`,
      );
    }

    await client.query('COMMIT');

    console.log('\nDone.');
    console.log(
      JSON.stringify(
        {
          email: EMAIL,
          routines: created.map((r) => ({ id: r.id, title: r.title })),
          sessions: sessionCount,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
