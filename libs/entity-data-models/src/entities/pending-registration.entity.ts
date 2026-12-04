import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Signup in progress — no row in `users` until email OTP succeeds.
 */
@Entity('pending_registrations')
export class PendingRegistrationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  @Index()
  email!: string;

  @Column()
  name!: string;

  @Column()
  passwordHash!: string;

  @Column({ type: 'varchar', nullable: true })
  emailVerificationTokenHash?: string | null;

  @Column({ type: 'timestamp', nullable: true })
  emailVerificationTokenExpiresAt?: Date | null;

  @Column({ type: 'int', default: 0 })
  emailVerificationAttempts!: number;

  @Column({ type: 'timestamp', nullable: true })
  emailVerificationRequestedAt?: Date | null;

  /** When this pending signup expires and can be replaced. */
  @Column({ type: 'timestamp' })
  expiresAt!: Date;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
