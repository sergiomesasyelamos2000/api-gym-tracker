import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Re-score exercise.popularity using Spanish + English name fragments.
 * Previous seed only matched exact English names against a Spanish catalog.
 */
export class ReseedExercisePopularity1776000000000
  implements MigrationInterface
{
  name = 'ReseedExercisePopularity1776000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
WITH normalized AS (
  SELECT
    id,
    lower(
      translate(
        name,
        'ÁÀÂÄÃÅáàâäãåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÖÕóòôöõÚÙÛÜúùûüÑñÇç',
        'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuNnCc'
      )
    ) AS n
  FROM exercise_entity
)
UPDATE exercise_entity e
SET popularity = CASE
  WHEN n.n LIKE '%press de banca%'
    OR n.n LIKE '%bench press%'
    OR n.n LIKE '%sentadilla trasera%'
    OR n.n LIKE '%back squat%'
    OR (n.n LIKE '%sentadilla%' AND n.n NOT LIKE '%bulgara%' AND n.n NOT LIKE '%goblet%')
    OR (n.n LIKE '%squat%' AND n.n NOT LIKE '%jump%' AND n.n NOT LIKE '%hack%')
    OR n.n LIKE '%peso muerto%'
    OR n.n LIKE '%deadlift%'
    OR n.n LIKE '%dominada%'
    OR n.n LIKE '%pull-up%'
    OR n.n LIKE '%pull up%'
    OR n.n LIKE '%press militar%'
    OR n.n LIKE '%overhead press%'
    OR n.n LIKE '%military press%'
    OR n.n LIKE '%remo con barra%'
    OR n.n LIKE '%barbell row%'
    OR n.n LIKE '%fondos en%'
    OR n.n LIKE '% dips%'
    OR n.n = 'dips'
    OR n.n LIKE 'dips %'
  THEN 100
  WHEN n.n LIKE '%zancada%'
    OR n.n LIKE '%lunge%'
    OR n.n LIKE '%prensa de piernas%'
    OR n.n LIKE '%leg press%'
    OR n.n LIKE '%jalon%'
    OR n.n LIKE '%lat pulldown%'
    OR n.n LIKE '%pull-down%'
    OR n.n LIKE '%remo en polea%'
    OR n.n LIKE '%cable row%'
    OR n.n LIKE '%seated row%'
    OR n.n LIKE '%press inclinado%'
    OR n.n LIKE '%incline press%'
    OR n.n LIKE '%face pull%'
    OR n.n LIKE '%hip thrust%'
    OR n.n LIKE '%empuje de cadera%'
    OR n.n LIKE '%curl de biceps%'
    OR n.n LIKE '%bicep curl%'
    OR n.n LIKE '%extension de triceps%'
    OR n.n LIKE '%triceps extension%'
    OR n.n LIKE '%elevaciones laterales%'
    OR n.n LIKE '%lateral raise%'
  THEN 70
  WHEN n.n LIKE '%press%'
    OR n.n LIKE '%remo%'
    OR n.n LIKE '% row%'
    OR n.n LIKE 'row %'
    OR n.n LIKE '%curl%'
    OR n.n LIKE '%plancha%'
    OR n.n LIKE '%plank%'
    OR n.n LIKE '%crunch%'
    OR n.n LIKE '%abdominal%'
    OR n.n LIKE '%gemelo%'
    OR n.n LIKE '%calf%'
    OR n.n LIKE '%prensa%'
    OR n.n LIKE '%pulldown%'
    OR n.n LIKE '%apertura%'
    OR n.n LIKE '%fly%'
    OR n.n LIKE '%pajaro%'
  THEN 40
  ELSE 0
END
FROM normalized n
WHERE e.id = n.id
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "exercise_entity" SET "popularity" = 0`,
    );
  }
}
