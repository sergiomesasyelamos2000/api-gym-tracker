// ==================== REQUEST DTOs ====================

export interface LoginRequestDto {
  email: string;
  password: string;
}

export interface RegisterRequestDto {
  email: string;
  password: string;
  name: string;
}

export interface RegisterResponseDto {
  message: string;
  email: string;
  requiresEmailVerification: true;
}

export interface VerifyEmailRequestDto {
  email: string;
  code: string;
}

export interface ResendEmailVerificationRequestDto {
  email: string;
}

export interface ResendEmailVerificationResponseDto {
  message: string;
}

export interface GoogleAuthRequestDto {
  accessToken: string;
  userInfo: {
    id: string;
    email: string;
    name: string;
    picture?: string;
  };
}

export interface RefreshTokenRequestDto {
  refreshToken: string;
}

export interface ForgotPasswordRequestDto {
  email: string;
}

export interface ForgotPasswordResponseDto {
  message: string;
}

export interface VerifyPasswordResetRequestDto {
  email: string;
  code: string;
}

export interface VerifyPasswordResetResponseDto {
  message: string;
}

export interface ResetPasswordRequestDto {
  email: string;
  code: string;
  newPassword: string;
}

export interface UpdateUserProfileDto {
  email?: string;
  name?: string;
  picture?: string;
}

// ==================== RESPONSE DTOs ====================

export interface UserResponseDto {
  id: string;
  email: string;
  name: string;
  picture?: string;
  emailVerified?: boolean;
  pendingEmail?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthTokensDto {
  accessToken: string;
  refreshToken: string;
  expiresIn: number; // In seconds
}

export interface AuthResponseDto {
  user: UserResponseDto;
  tokens: AuthTokensDto;
}
