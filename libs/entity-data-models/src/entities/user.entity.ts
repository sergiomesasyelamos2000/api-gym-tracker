import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('users')
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  email!: string;

  @Column()
  name!: string;

  @Column({ nullable: true })
  password?: string; // Nullable porque usuarios OAuth no tienen password

  @Column({ nullable: true })
  picture?: string;

  @Column({ nullable: true })
  @Index()
  googleId?: string;

  @Column({ nullable: true })
  @Index()
  appleId?: string;

  @Column({ nullable: true })
  refreshToken?: string; // Para almacenar el refresh token

  @Column({ type: 'varchar', nullable: true })
  resetPasswordTokenHash?: string | null;

  @Column({ type: 'timestamp', nullable: true })
  resetPasswordTokenExpiresAt?: Date | null;

  @Column({ type: 'int', default: 0 })
  resetPasswordAttempts!: number;

  @Column({ type: 'timestamp', nullable: true })
  resetPasswordRequestedAt?: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  emailVerifiedAt?: Date | null;

  @Column({ type: 'varchar', nullable: true })
  emailVerificationTokenHash?: string | null;

  @Column({ type: 'timestamp', nullable: true })
  emailVerificationTokenExpiresAt?: Date | null;

  @Column({ type: 'int', default: 0 })
  emailVerificationAttempts!: number;

  @Column({ type: 'timestamp', nullable: true })
  emailVerificationRequestedAt?: Date | null;

  /** New email awaiting OTP; current `email` stays active until verified. */
  @Column({ type: 'varchar', nullable: true })
  pendingEmail?: string | null;

  @Column({ type: 'int', default: 0 })
  aiChatUsageCount!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
