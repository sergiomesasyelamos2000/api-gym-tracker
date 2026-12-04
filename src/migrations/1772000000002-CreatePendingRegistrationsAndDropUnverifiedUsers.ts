import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePendingRegistrationsAndDropUnverifiedUsers1772000000002
  implements MigrationInterface
{
  name = 'CreatePendingRegistrationsAndDropUnverifiedUsers1772000000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "pending_registrations" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "email" character varying NOT NULL,
        "name" character varying NOT NULL,
        "passwordHash" character varying NOT NULL,
        "emailVerificationTokenHash" character varying,
        "emailVerificationTokenExpiresAt" TIMESTAMP,
        "emailVerificationAttempts" integer NOT NULL DEFAULT 0,
        "emailVerificationRequestedAt" TIMESTAMP,
        "expiresAt" TIMESTAMP NOT NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_pending_registrations_email" UNIQUE ("email")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pending_registrations_email"
      ON "pending_registrations" ("email")
    `);

    // Signup must not leave unverified rows in users — drop legacy leftovers.
    await queryRunner.query(`
      DELETE FROM "users"
      WHERE "emailVerifiedAt" IS NULL
        AND "password" IS NOT NULL
        AND "googleId" IS NULL
        AND "appleId" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_pending_registrations_email"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "pending_registrations"`);
  }
}
