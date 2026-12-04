import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  NotFoundException,
  BadRequestException,
  Logger,
  Inject,
  forwardRef,
  Optional,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import {
  UserEntity,
  ForgotPasswordRequestDto,
  ForgotPasswordResponseDto,
  LoginRequestDto,
  RegisterRequestDto,
  GoogleAuthRequestDto,
  RefreshTokenRequestDto,
  ResetPasswordRequestDto,
  VerifyPasswordResetRequestDto,
  VerifyPasswordResetResponseDto,
  UpdateUserProfileDto,
  FavoriteProductEntity,
  CustomProductEntity,
  CustomMealEntity,
  ShoppingListItemEntity,
  NutritionPlanEntity,
  FoodEntryEntity,
  UserNutritionProfileEntity,
  SubscriptionEntity,
  RoutineEntity,
  RoutineFolderEntity,
  RoutineSessionEntity,
  RoutineExerciseEntity,
  SetEntity,
} from '@app/entity-data-models';
import type { AppleLoginDto } from '@app/entity-data-models/dtos/frontend-types';
import type { AuthResponse, AuthTokens, UserResponse } from '@sergiomesasyelamos2000/shared';
import cloudinary from '../../../config/cloudinary.config';
import { OAuth2Client } from 'google-auth-library';
import { createHash, createPublicKey, randomBytes, type JsonWebKey } from 'crypto';
import { EmailService } from './email.service';
import { userExistenceCache } from './utils/user-existence.cache';
import { StripeService } from '../subscription/stripe.service';
import * as jwt from 'jsonwebtoken';

interface AppleIdentityTokenPayload extends jwt.JwtPayload {
  sub: string;
  email?: string;
}

interface AppleJwk {
  kty: string;
  kid: string;
  use: string;
  alg: string;
  n: string;
  e: string;
}

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 72;
const PASSWORD_RESET_CODE_TTL_MS = 10 * 60 * 1000;
const PASSWORD_RESET_CODE_TTL_MINUTES = 10;
const PASSWORD_RESET_CODE_LENGTH = 6;
const PASSWORD_RESET_MAX_ATTEMPTS = 5;
const PASSWORD_RESET_RESEND_COOLDOWN_MS = 60 * 1000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private googleClient: OAuth2Client;
  private static appleKeysCache:
    | { expiresAt: number; keys: AppleJwk[] }
    | null = null;

  constructor(
    private jwtService: JwtService,
    @InjectRepository(UserEntity)
    private userRepository: Repository<UserEntity>,
    private readonly emailService: EmailService,
    @Optional()
    @Inject(forwardRef(() => StripeService))
    private readonly stripeService?: StripeService,
  ) {
    this.googleClient = new OAuth2Client();
  }

  // ==================== LOGIN ====================

  async login(credentials: LoginRequestDto): Promise<AuthResponse> {
    const email = credentials.email.trim().toLowerCase();
    const { password } = credentials;

    if (!this.isValidEmail(email)) {
      throw new BadRequestException('Email inválido');
    }

    // Find user by email
    const user = await this.userRepository.findOne({ where: { email } });

    if (!user || !user.password) {
      throw new UnauthorizedException(
        'Correo electrónico o contraseña incorrectos',
      );
    }

    // Verify password
    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      throw new UnauthorizedException(
        'Correo electrónico o contraseña incorrectos',
      );
    }

    // Generate tokens
    const tokens = await this.generateTokens(user);

    // Save refresh token
    user.refreshToken = tokens.refreshToken;
    await this.userRepository.save(user);

    return {
      user: this.mapUserToDto(user),
      tokens,
    };
  }

  // ==================== REGISTER ====================

  async register(userData: RegisterRequestDto): Promise<AuthResponse> {
    const email = userData.email.trim().toLowerCase();
    const password = userData.password;
    const name = userData.name.trim();

    if (!this.isValidEmail(email)) {
      throw new BadRequestException('Email inválido');
    }

    if (name.length < 2 || name.length > 80) {
      throw new BadRequestException(
        'El nombre debe tener entre 2 y 80 caracteres',
      );
    }

    this.assertStrongPassword(password);

    // Check if user already exists
    const existingUser = await this.userRepository.findOne({
      where: { email },
    });

    if (existingUser) {
      throw new ConflictException('User with this email already exists');
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create new user
    const newUser = this.userRepository.create({
      email,
      password: hashedPassword,
      name,
    });

    const savedUser = await this.userRepository.save(newUser);

    // Generate tokens
    const tokens = await this.generateTokens(savedUser);

    // Save refresh token
    savedUser.refreshToken = tokens.refreshToken;
    await this.userRepository.save(savedUser);

    return {
      user: this.mapUserToDto(savedUser),
      tokens,
    };
  }

  // ==================== GOOGLE AUTH ====================

  async googleAuth(googleData: GoogleAuthRequestDto): Promise<AuthResponse> {
    const { userInfo } = googleData;

    // Try to find existing user by Google ID or email
    let user = await this.userRepository.findOne({
      where: [{ googleId: userInfo.id }, { email: userInfo.email }],
    });

    if (user) {
      // Update Google ID if not set
      if (!user.googleId) {
        user.googleId = userInfo.id;
      }

      // Update profile picture if provided
      if (userInfo.picture && !user.picture) {
        user.picture = userInfo.picture;
      }
    } else {
      // Create new user
      user = this.userRepository.create({
        email: userInfo.email,
        name: userInfo.name,
        googleId: userInfo.id,
        picture: userInfo.picture,
      });
    }

    const savedUser = await this.userRepository.save(user);

    // Generate tokens
    const tokens = await this.generateTokens(savedUser);

    // Save refresh token
    savedUser.refreshToken = tokens.refreshToken;
    await this.userRepository.save(savedUser);

    return {
      user: this.mapUserToDto(savedUser),
      tokens,
    };
  }

  // ==================== GOOGLE AUTH SEGURO ====================

  async googleLogin(token: string): Promise<AuthResponse> {
    try {
      // 1. VERIFICAR EL TOKEN CON GOOGLE
      // Filtrar IDs que no estén definidos en las variables de entorno
      const audiences = [
        process.env.GOOGLE_CLIENT_ID_WEB,
        process.env.GOOGLE_CLIENT_ID_IOS,
        process.env.GOOGLE_CLIENT_ID_ANDROID,
      ].filter((id): id is string => !!id);

      const ticket = await this.googleClient.verifyIdToken({
        idToken: token,
        audience: audiences,
      });

      // 2. OBTENER DATOS SEGUROS DEL PAYLOAD
      const payload = ticket.getPayload();

      if (!payload) {
        throw new UnauthorizedException('Invalid Google Token payload');
      }

      const { email, name, picture, sub: googleId } = payload;

      // 3. BUSCAR O CREAR USUARIO (Lógica idéntica a la que tenías, pero con datos verificados)
      let user = await this.userRepository.findOne({
        where: [{ googleId }, { email }],
      });

      if (user) {
        // Actualizar info si ya existe
        if (!user.googleId) user.googleId = googleId;
        if (!user.picture && picture) user.picture = picture;
      } else {
        // Registrar nuevo usuario
        user = this.userRepository.create({
          email,
          name: name,
          googleId,
          picture,
          // Usuarios de Google no tienen password, usamos undefined si la columna permite nulos o es opcional
          // Si la entidad espera string explícito, habría que revisar la entidad, pero undefined suele ser seguro para 'create'
        });
      }

      const savedUser = await this.userRepository.save(user);

      // 4. GENERAR TOKENS DE TU APP (JWT)
      const tokens = await this.generateTokens(savedUser);
      savedUser.refreshToken = tokens.refreshToken;
      await this.userRepository.save(savedUser);

      return {
        user: this.mapUserToDto(savedUser),
        tokens,
      };
    } catch (error) {
      console.error('Google Auth Error:', error);
      throw new UnauthorizedException('Invalid Google Token');
    }
  }

  // ==================== APPLE AUTH ====================

  async appleLogin(dto: AppleLoginDto): Promise<AuthResponse> {
    if (!dto.identityToken) {
      throw new BadRequestException('Apple identity token is required');
    }

    const payload = await this.verifyAppleIdentityToken(dto.identityToken);
    const appleId = payload.sub;
    // Prefer client email from first-time Apple credential when JWT omits it.
    const email =
      payload.email?.trim().toLowerCase() ||
      dto.email?.trim().toLowerCase() ||
      undefined;

    let user = await this.userRepository.findOne({
      where: email ? [{ appleId }, { email }] : { appleId },
    });
    if (user) {
      if (!user.appleId) {
        user.appleId = appleId;
      }

      if (email && !user.email) {
        user.email = email;
      }

      const displayName = this.resolveAppleDisplayName(dto, email);
      const appleProvidedFullName = this.hasAppleFullName(dto);
      if (
        displayName &&
        (appleProvidedFullName
          ? this.shouldReplaceAppleDisplayName(user.name, user.email)
          : !user.name || user.name.trim().length === 0)
      ) {
        user.name = displayName;
      }
    } else {
      if (!email) {
        throw new BadRequestException(
          'Apple no proporciono un email para crear la cuenta. Elimina el permiso de EvoFit en tu Apple ID y vuelve a intentarlo.',
        );
      }

      user = this.userRepository.create({
        email,
        name: this.resolveAppleDisplayName(dto, email),
        appleId,
      });
    }

    const savedUser = await this.userRepository.save(user);
    const tokens = await this.generateTokens(savedUser);
    savedUser.refreshToken = tokens.refreshToken;
    await this.userRepository.save(savedUser);

    return {
      user: this.mapUserToDto(savedUser),
      tokens,
    };
  }

  // ==================== LOGOUT ====================

  async logout(userId: string): Promise<void> {
    // Remove refresh token from database
    await this.userRepository.update(userId, { refreshToken: undefined });
  }

  // ==================== REFRESH TOKEN ====================

  async refreshToken(dto: RefreshTokenRequestDto): Promise<AuthResponse> {
    const { refreshToken } = dto;

    try {
      // Verify refresh token
      const payload = this.jwtService.verify(refreshToken);

      // Find user
      const user = await this.userRepository.findOne({
        where: {
          id: payload.sub,
          refreshToken: refreshToken,
        },
      });

      if (!user) {
        throw new UnauthorizedException('Invalid refresh token');
      }

      // Generate new tokens
      const tokens = await this.generateTokens(user);

      // Update refresh token in database
      user.refreshToken = tokens.refreshToken;
      await this.userRepository.save(user);

      return {
        user: this.mapUserToDto(user),
        tokens,
      };
    } catch (error) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
  }

  async forgotPassword(
    dto: ForgotPasswordRequestDto,
  ): Promise<ForgotPasswordResponseDto> {
    const email = dto.email.trim().toLowerCase();

    if (!this.isValidEmail(email)) {
      throw new BadRequestException('Email inválido');
    }

    const user = await this.userRepository.findOne({ where: { email } });

    if (!user) {
      return {
        message:
          'Si el email existe, recibirás un código para restablecer tu contraseña.',
      };
    }

    const now = Date.now();
    if (
      user.resetPasswordRequestedAt &&
      now - user.resetPasswordRequestedAt.getTime() <
        PASSWORD_RESET_RESEND_COOLDOWN_MS
    ) {
      return {
        message:
          'Si el email existe, recibirás un código para restablecer tu contraseña.',
      };
    }

    const code = this.generateNumericCode(PASSWORD_RESET_CODE_LENGTH);
    const codeHash = this.hashToken(code);

    user.resetPasswordTokenHash = codeHash;
    user.resetPasswordTokenExpiresAt = new Date(now + PASSWORD_RESET_CODE_TTL_MS);
    user.resetPasswordAttempts = 0;
    user.resetPasswordRequestedAt = new Date(now);

    await this.userRepository.save(user);
    try {
      await this.emailService.sendPasswordResetCode(
        email,
        code,
        PASSWORD_RESET_CODE_TTL_MINUTES,
      );
    } catch (error) {
      // If email delivery fails, clear reset state so the user can retry immediately.
      // Use null (not undefined) so TypeORM persists NULL and clears the columns.
      user.resetPasswordTokenHash = null;
      user.resetPasswordTokenExpiresAt = null;
      user.resetPasswordAttempts = 0;
      user.resetPasswordRequestedAt = null;
      await this.userRepository.save(user);
      throw error;
    }

    return {
      message:
        'Si el email existe, recibirás un código para restablecer tu contraseña.',
    };
  }

  async verifyPasswordResetCode(
    dto: VerifyPasswordResetRequestDto,
  ): Promise<VerifyPasswordResetResponseDto> {
    const email = dto.email.trim().toLowerCase();
    const code = dto.code.trim();

    if (!this.isValidEmail(email)) {
      throw new BadRequestException('Email inválido');
    }

    if (!/^\d{6}$/.test(code)) {
      throw new BadRequestException('Código inválido');
    }

    const user = await this.userRepository.findOne({ where: { email } });
    await this.assertPasswordResetCode(user, code);

    return { message: 'Código verificado correctamente' };
  }

  async resetPassword(dto: ResetPasswordRequestDto): Promise<void> {
    const email = dto.email.trim().toLowerCase();
    const code = dto.code.trim();
    const newPassword = dto.newPassword;

    if (!this.isValidEmail(email)) {
      throw new BadRequestException('Email inválido');
    }

    if (!/^\d{6}$/.test(code)) {
      throw new BadRequestException('Código inválido');
    }

    this.assertStrongPassword(newPassword);

    const user = await this.userRepository.findOne({ where: { email } });
    const verifiedUser = await this.assertPasswordResetCode(user, code);

    verifiedUser.password = await bcrypt.hash(newPassword, 10);
    verifiedUser.resetPasswordTokenHash = null;
    verifiedUser.resetPasswordTokenExpiresAt = null;
    verifiedUser.resetPasswordAttempts = 0;
    verifiedUser.resetPasswordRequestedAt = null;
    verifiedUser.refreshToken = undefined;

    await this.userRepository.save(verifiedUser);
  }

  /**
   * Validates the OTP without consuming it. Wrong codes increment attempts.
   */
  private async assertPasswordResetCode(
    user: UserEntity | null,
    code: string,
  ): Promise<UserEntity> {
    if (!user || !user.resetPasswordTokenHash || !user.resetPasswordTokenExpiresAt) {
      throw new BadRequestException('Código inválido o expirado');
    }

    if (user.resetPasswordTokenExpiresAt.getTime() < Date.now()) {
      throw new BadRequestException('Código inválido o expirado');
    }

    if (user.resetPasswordAttempts >= PASSWORD_RESET_MAX_ATTEMPTS) {
      user.resetPasswordTokenHash = null;
      user.resetPasswordTokenExpiresAt = null;
      user.resetPasswordAttempts = 0;
      user.resetPasswordRequestedAt = null;
      await this.userRepository.save(user);
      throw new BadRequestException('Código inválido o expirado');
    }

    if (this.hashToken(code) !== user.resetPasswordTokenHash) {
      user.resetPasswordAttempts += 1;
      await this.userRepository.save(user);
      throw new BadRequestException('Código inválido o expirado');
    }

    return user;
  }

  // ==================== GET CURRENT USER ====================

  async getCurrentUser(userId: string): Promise<UserResponse> {
    const user = await this.userRepository.findOne({ where: { id: userId } });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return this.mapUserToDto(user);
  }

  // ==================== UPDATE USER PROFILE ====================

  async updateUserProfile(
    userId: string,
    updates: UpdateUserProfileDto,
  ): Promise<UserResponse> {
    const user = await this.userRepository.findOne({ where: { id: userId } });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (updates.email !== undefined) {
      const normalizedEmail = updates.email.trim().toLowerCase();

      if (!normalizedEmail) {
        throw new BadRequestException('Email cannot be empty');
      }

      if (normalizedEmail !== user.email) {
        const existingUser = await this.userRepository.findOne({
          where: { email: normalizedEmail },
        });

        if (existingUser && existingUser.id !== userId) {
          throw new ConflictException('User with this email already exists');
        }
      }

      user.email = normalizedEmail;
    }

    // Update fields
    if (updates.name !== undefined) {
      user.name = updates.name.trim();
    }

    if (updates.picture !== undefined) {
      if (updates.picture && updates.picture.startsWith('data:image/')) {
        user.picture = await this.uploadProfileImage(updates.picture);
      } else {
        user.picture = updates.picture;
      }
    }

    const updatedUser = await this.userRepository.save(user);

    return this.mapUserToDto(updatedUser);
  }

  // ==================== DELETE ACCOUNT ====================

  async deleteAccount(userId: string): Promise<void> {
    const user = await this.userRepository.findOne({ where: { id: userId } });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const subscription = await this.userRepository.manager.findOne(
      SubscriptionEntity,
      { where: { userId } },
    );

    await this.cancelStripeSubscriptionBestEffort(subscription);
    await this.destroyUserCloudinaryAssetsBestEffort(userId, user.picture);

    await this.userRepository.manager.transaction(async (manager) => {
      await this.purgeUserOwnedRows(manager, userId);
    });

    userExistenceCache.set(userId, false);
  }

  /**
   * Explicit GDPR purge of every user-owned row. Does not rely solely on DB CASCADE.
   */
  private async purgeUserOwnedRows(
    manager: EntityManager,
    userId: string,
  ): Promise<void> {
    // Nutrition tables without / with weak FKs
    await manager.delete(FavoriteProductEntity, { userId });
    await manager.delete(ShoppingListItemEntity, { userId });
    await manager.delete(CustomMealEntity, { userId });
    await manager.delete(CustomProductEntity, { userId });
    await manager.delete(FoodEntryEntity, { userId });
    await manager.delete(UserNutritionProfileEntity, { userId });
    await manager.delete(NutritionPlanEntity, { userId });

    // Workouts: deepest children first, then routines/folders
    const routines = await manager.find(RoutineEntity, {
      where: { userId },
      select: ['id'],
    });
    const routineIds = routines.map((routine) => routine.id);

    if (routineIds.length > 0) {
      const exercises = await manager
        .createQueryBuilder(RoutineExerciseEntity, 're')
        .select('re.id', 'id')
        .where('re.routineId IN (:...routineIds)', { routineIds })
        .getRawMany<{ id: string }>();
      const exerciseIds = exercises.map((exercise) => exercise.id);

      if (exerciseIds.length > 0) {
        await manager
          .createQueryBuilder()
          .delete()
          .from(SetEntity)
          .where('"routineExerciseId" IN (:...exerciseIds)', { exerciseIds })
          .execute();
      }

      await manager
        .createQueryBuilder()
        .delete()
        .from(RoutineExerciseEntity)
        .where('"routineId" IN (:...routineIds)', { routineIds })
        .execute();

      await manager
        .createQueryBuilder()
        .delete()
        .from(RoutineSessionEntity)
        .where('"routineId" IN (:...routineIds)', { routineIds })
        .execute();

      await manager.delete(RoutineEntity, { userId });
    }

    await manager.delete(RoutineFolderEntity, { userId });
    await manager.delete(SubscriptionEntity, { userId });
    await manager.delete(UserEntity, { id: userId });
  }

  private async cancelStripeSubscriptionBestEffort(
    subscription: SubscriptionEntity | null,
  ): Promise<void> {
    const stripeSubscriptionId = subscription?.stripeSubscriptionId;
    if (!stripeSubscriptionId || !this.stripeService) {
      return;
    }

    try {
      await this.stripeService.cancelSubscription(stripeSubscriptionId, true);
      this.logger.log(
        `Canceled Stripe subscription ${stripeSubscriptionId} during account deletion`,
      );
    } catch (error) {
      this.logger.warn(
        `Best-effort Stripe cancel failed for ${stripeSubscriptionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async destroyUserCloudinaryAssetsBestEffort(
    userId: string,
    profilePicture?: string | null,
  ): Promise<void> {
    const urls: string[] = [];
    if (profilePicture) {
      urls.push(profilePicture);
    }

    try {
      const [products, meals] = await Promise.all([
        this.userRepository.manager.find(CustomProductEntity, {
          where: { userId },
          select: ['id', 'image'],
        }),
        this.userRepository.manager.find(CustomMealEntity, {
          where: { userId },
          select: ['id', 'image'],
        }),
      ]);

      for (const product of products) {
        if (product.image) urls.push(product.image);
      }
      for (const meal of meals) {
        if (meal.image) urls.push(meal.image);
      }
    } catch (error) {
      this.logger.warn(
        `Could not load custom media for Cloudinary purge: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    await Promise.all(
      urls.map((url) => this.destroyCloudinaryUrlBestEffort(url)),
    );
  }

  private async destroyCloudinaryUrlBestEffort(url: string): Promise<void> {
    if (!url.includes('cloudinary.com')) {
      return;
    }

    try {
      const publicId = this.extractCloudinaryPublicId(url);
      if (publicId) {
        await cloudinary.uploader.destroy(publicId);
      }
    } catch (error) {
      this.logger.warn(
        `Cloudinary destroy failed for ${url}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private extractCloudinaryPublicId(url: string): string {
    const nutritionMatch = url.match(/nutrition\/(?:products|meals)\/[^.\/]+/);
    if (nutritionMatch?.[0]) {
      return nutritionMatch[0];
    }

    const profileMatch = url.match(/users\/profile\/[^.\/]+/);
    if (profileMatch?.[0]) {
      return profileMatch[0];
    }

    const uploadMatch = url.match(/\/upload\/(?:v\d+\/)?(.+)\.[a-zA-Z0-9]+$/);
    return uploadMatch?.[1] || '';
  }

  // ==================== HELPER METHODS ====================

  private async generateTokens(user: UserEntity): Promise<AuthTokens> {
    const payload = {
      sub: user.id,
      email: user.email,
      name: user.name,
    };

    const accessToken = this.jwtService.sign(payload, {
      expiresIn: '1d', // Access token expires in 1 day
    });

    const refreshToken = this.jwtService.sign(payload, {
      expiresIn: '30d', // Refresh token expires in 30 days
    });

    return {
      accessToken,
      refreshToken,
      expiresIn: 86400, // 1 day in seconds (24 * 60 * 60)
    };
  }

  private mapUserToDto(user: UserEntity): UserResponse {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      picture: user.picture,
      googleId: user.googleId,
      appleId: user.appleId,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  // Legacy method for OAuth (Google/Apple) - kept for backward compatibility
  async validateOAuthLogin(
    user: UserEntity,
    provider: string,
  ): Promise<{ accessToken: string; user: UserEntity }> {
    const payload = {
      sub: user.id,
      email: user.email,
      provider,
    };

    return {
      accessToken: this.jwtService.sign(payload),
      user,
    };
  }

  // Legacy method for Google token validation - kept for backward compatibility
  async validateGoogleAccessToken(
    accessToken: string,
    userInfo: { email: string; name: string; id: string; picture?: string },
  ): Promise<AuthResponse> {
    // This is now handled by googleAuth method
    return this.googleAuth({
      accessToken,
      userInfo,
    });
  }

  private async uploadProfileImage(base64Image: string): Promise<string> {
    try {
      const result = await cloudinary.uploader.upload(base64Image, {
        folder: 'users/profile',
        resource_type: 'image',
        transformation: [
          { width: 512, height: 512, crop: 'limit' },
          { quality: 'auto' },
          { fetch_format: 'auto' },
        ],
      });

      return result.secure_url;
    } catch (error) {
      throw new BadRequestException('No se pudo procesar la imagen de perfil');
    }
  }

  private isValidEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  private assertStrongPassword(password: string): void {
    const hasMinLength = password.length >= PASSWORD_MIN_LENGTH;
    const hasMaxLength = password.length <= PASSWORD_MAX_LENGTH;
    const hasUpper = /[A-Z]/.test(password);
    const hasLower = /[a-z]/.test(password);
    const hasDigit = /\d/.test(password);
    const hasSpecial = /[^A-Za-z0-9]/.test(password);

    if (
      !hasMinLength ||
      !hasMaxLength ||
      !hasUpper ||
      !hasLower ||
      !hasDigit ||
      !hasSpecial
    ) {
      throw new BadRequestException(
        'La contraseña debe tener 8-72 caracteres e incluir mayúscula, minúscula, número y símbolo',
      );
    }
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private generateNumericCode(length: number): string {
    const bytes = randomBytes(length);
    let code = '';
    for (let i = 0; i < length; i += 1) {
      code += (bytes[i] % 10).toString();
    }
    return code;
  }

  private isApplePrivateRelayEmail(email?: string): boolean {
    if (!email) return false;
    return email.trim().toLowerCase().endsWith('@privaterelay.appleid.com');
  }

  private hasAppleFullName(dto: AppleLoginDto): boolean {
    return !!(
      dto.fullName?.givenName?.trim() || dto.fullName?.familyName?.trim()
    );
  }

  /** Apple identity `sub` style: 001234.abcdef....1234 */
  private static readonly APPLE_SUB_NAME_RE = /^\d{6}\.[a-z0-9]+\.\d+$/i;

  /** Long alphanumeric/hex token with no spaces — typical relay local-part / opaque id */
  private static readonly APPLE_OPAQUE_ID_NAME_RE = /^[a-z0-9._-]{10,}$/i;

  private looksLikeAppleAssignedId(name: string): boolean {
    const trimmed = name.trim();
    if (!trimmed || /\s/.test(trimmed)) return false;
    if (AuthService.APPLE_SUB_NAME_RE.test(trimmed)) return true;
    if (
      AuthService.APPLE_OPAQUE_ID_NAME_RE.test(trimmed) &&
      !/[aeiouáéíóú]/i.test(trimmed)
    ) {
      return true;
    }
    return (
      AuthService.APPLE_OPAQUE_ID_NAME_RE.test(trimmed) && trimmed.length >= 16
    );
  }

  private isLikelyApplePlaceholderName(
    name?: string | null,
    email?: string | null,
  ): boolean {
    const trimmed = name?.trim() ?? '';
    if (!trimmed) return true;
    if (trimmed.toLowerCase() === 'usuario apple') return true;

    if (email) {
      const localPart = email.split('@')[0]?.trim().toLowerCase();
      if (localPart && trimmed.toLowerCase() === localPart) {
        return true;
      }
    }

    if (this.looksLikeAppleAssignedId(trimmed)) {
      return true;
    }

    if (
      this.isApplePrivateRelayEmail(email ?? undefined) &&
      AuthService.APPLE_OPAQUE_ID_NAME_RE.test(trimmed)
    ) {
      return true;
    }

    return false;
  }

  private shouldReplaceAppleDisplayName(
    currentName?: string | null,
    currentEmail?: string | null,
  ): boolean {
    return this.isLikelyApplePlaceholderName(currentName, currentEmail);
  }

  private resolveAppleDisplayName(
    dto: AppleLoginDto,
    fallbackEmail?: string,
  ): string {
    const fullName = [dto.fullName?.givenName, dto.fullName?.familyName]
      .filter((part): part is string => !!part && part.trim().length > 0)
      .map((part) => part.trim())
      .join(' ')
      .trim();

    if (fullName) {
      return fullName;
    }

    // Never use private-relay local-part as a display name (looks like a random id).
    if (fallbackEmail && !this.isApplePrivateRelayEmail(fallbackEmail)) {
      const localPart = fallbackEmail.split('@')[0]?.trim();
      if (localPart) {
        return localPart;
      }
    }

    return 'Usuario Apple';
  }

  private getAppleAudiences(): string[] {
    return [
      process.env.APPLE_CLIENT_ID,
      process.env.APPLE_CLIENT_ID_IOS,
      process.env.APPLE_BUNDLE_ID,
    ]
      .filter((value): value is string => !!value)
      .map((value) => value.trim())
      .filter((value, index, array) => value.length > 0 && array.indexOf(value) === index);
  }

  private async verifyAppleIdentityToken(
    identityToken: string,
  ): Promise<AppleIdentityTokenPayload> {
    const decoded = jwt.decode(identityToken, { complete: true });

    if (!decoded || typeof decoded !== 'object' || !decoded.header?.kid) {
      throw new UnauthorizedException('Invalid Apple identity token');
    }

    const audiences = this.getAppleAudiences();
    if (audiences.length === 0) {
      throw new UnauthorizedException(
        'Apple login is not configured on the server',
      );
    }

    const keys = await this.getAppleSigningKeys();
    const signingKey = keys.find(
      (key) =>
        key.kid === decoded.header.kid &&
        (!decoded.header.alg || key.alg === decoded.header.alg),
    );

    if (!signingKey) {
      throw new UnauthorizedException('Unable to find Apple signing key');
    }

    try {
      const publicKey = createPublicKey({
        key: signingKey as unknown as JsonWebKey,
        format: 'jwk',
      });

      const audienceOption =
        audiences.length === 1
          ? audiences[0]
          : (audiences as [string, ...string[]]);

      return jwt.verify(identityToken, publicKey, {
        algorithms: ['RS256'],
        issuer: 'https://appleid.apple.com',
        audience: audienceOption,
      }) as AppleIdentityTokenPayload;
    } catch (error) {
      console.error('Apple Auth Error:', error);
      throw new UnauthorizedException('Invalid Apple identity token');
    }
  }

  private async getAppleSigningKeys(): Promise<AppleJwk[]> {
    const now = Date.now();
    const cached = AuthService.appleKeysCache;

    if (cached && cached.expiresAt > now) {
      return cached.keys;
    }

    const response = await fetch('https://appleid.apple.com/auth/keys');
    if (!response.ok) {
      throw new UnauthorizedException('Unable to fetch Apple signing keys');
    }

    const data = (await response.json()) as { keys?: AppleJwk[] };
    const keys = Array.isArray(data.keys) ? data.keys : [];

    if (keys.length === 0) {
      throw new UnauthorizedException('Apple signing keys are unavailable');
    }

    AuthService.appleKeysCache = {
      keys,
      expiresAt: now + 60 * 60 * 1000,
    };

    return keys;
  }
}
