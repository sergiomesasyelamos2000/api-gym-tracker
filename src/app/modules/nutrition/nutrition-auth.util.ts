import { ForbiddenException } from '@nestjs/common';

/**
 * Prefer JWT identity. If the client also sends a userId (path/body/query),
 * it must match the authenticated user (backward-compatible IDOR guard).
 */
export function resolveNutritionUserId(
  authUserId: string,
  requestedUserId?: string | null,
): string {
  if (
    requestedUserId != null &&
    String(requestedUserId).trim() !== '' &&
    requestedUserId !== authUserId
  ) {
    throw new ForbiddenException(
      "Unauthorized: Cannot access another user's nutrition data",
    );
  }
  return authUserId;
}
