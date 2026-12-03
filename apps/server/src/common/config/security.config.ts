import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const logger = new Logger('SecurityConfig');

export const DEV_ACCESS_SECRET_FALLBACK =
  'syncnote_access_super_secret_key_2026_at_least_32_bytes';
export const DEV_REFRESH_SECRET_FALLBACK =
  'syncnote_refresh_super_secret_key_2026_at_least_32_bytes';
const DEV_SHARE_SECRET_FALLBACK =
  'syncnote_share_link_jwt_secret_token_key_2026';

export interface AuthSecurityConfig {
  accessSecret: string;
  refreshSecret: string;
  shareSecret: string;
  accessExpiresIn: string;
  refreshExpiresIn: string;
}

function isWeakSecret(
  value: string | undefined,
  knownDefault: string,
): boolean {
  if (!value || value.trim().length < 32) return true;
  return value.trim() === knownDefault;
}

export function loadAuthSecurityConfig(
  configService?: Pick<ConfigService, 'get'>,
): AuthSecurityConfig {
  const isProd = process.env.NODE_ENV === 'production';
  const getVal = (key: string) =>
    configService?.get<string>(key) ?? process.env[key];

  const rawAccess = getVal('JWT_ACCESS_SECRET')?.trim();
  const rawRefresh = getVal('JWT_REFRESH_SECRET')?.trim();
  const rawShare = getVal('JWT_SHARE_SECRET')?.trim();

  if (isProd) {
    if (isWeakSecret(rawAccess, DEV_ACCESS_SECRET_FALLBACK)) {
      throw new Error(
        'JWT_ACCESS_SECRET must be set to a non-default secret (>= 32 chars) in production',
      );
    }
    if (isWeakSecret(rawRefresh, DEV_REFRESH_SECRET_FALLBACK)) {
      throw new Error(
        'JWT_REFRESH_SECRET must be set to a non-default secret (>= 32 chars) in production',
      );
    }
    if (rawShare && isWeakSecret(rawShare, DEV_SHARE_SECRET_FALLBACK)) {
      throw new Error(
        'JWT_SHARE_SECRET must be at least 32 chars and non-default in production',
      );
    }
  } else if (
    process.env.NODE_ENV !== 'test' &&
    !process.env.JEST_WORKER_ID &&
    (isWeakSecret(rawAccess, DEV_ACCESS_SECRET_FALLBACK) ||
      isWeakSecret(rawRefresh, DEV_REFRESH_SECRET_FALLBACK))
  ) {
    logger.warn(
      'Using development fallback JWT secret; configure strong JWT_ACCESS_SECRET / JWT_REFRESH_SECRET before production deployment.',
    );
  }

  const accessSecret = rawAccess || DEV_ACCESS_SECRET_FALLBACK;
  const refreshSecret = rawRefresh || DEV_REFRESH_SECRET_FALLBACK;
  const shareSecret =
    rawShare && rawShare !== DEV_SHARE_SECRET_FALLBACK
      ? rawShare
      : accessSecret;

  return {
    accessSecret,
    refreshSecret,
    shareSecret,
    accessExpiresIn: getVal('JWT_ACCESS_EXPIRES_IN') || '2h',
    refreshExpiresIn: getVal('JWT_REFRESH_EXPIRES_IN') || '7d',
  };
}
