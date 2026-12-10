#!/usr/bin/env node
/**
 * Preflight checks for local development and production deployments.
 * Read-only: never prints secret values, never mutates the workspace.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const errors = [];
const warnings = [];
const notes = [];

const REQUIRED_KEYS = [
  'DATABASE_URL',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'REDIS_HOST',
  'MINIO_ENDPOINT',
  'MEILI_HOST',
];

const DEV_ACCESS_SECRET = 'syncnote_access_super_secret_key_2026_at_least_32_bytes';
const DEV_REFRESH_SECRET = 'syncnote_refresh_super_secret_key_2026_at_least_32_bytes';

function parseDotEnv(text) {
  const result = new Map();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result.set(key, value);
  }
  return result;
}

function checkVersion() {
  const major = Number(process.versions.node.split('.')[0]);
  if (!Number.isFinite(major) || major < 20) {
    errors.push(`Node.js ${process.versions.node} is too old; require >= 20.`);
  }
  try {
    const pnpmVersion = execSync('pnpm --version', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const majorPnpm = Number(pnpmVersion.split('.')[0]);
    if (majorPnpm !== 9) {
      warnings.push(`pnpm ${pnpmVersion} detected; the repository is pinned to pnpm 9.`);
    }
  } catch {
    errors.push('pnpm is not available on PATH; install pnpm 9 first.');
  }
}

function checkEnv() {
  const envPath = process.env.PREFLIGHT_ENV_FILE
    ? resolve(root, process.env.PREFLIGHT_ENV_FILE)
    : resolve(root, '.env');
  if (!existsSync(envPath)) {
    errors.push('Missing root .env. Run: cp .env.example .env');
    return new Map();
  }

  const env = parseDotEnv(readFileSync(envPath, 'utf8'));
  for (const key of REQUIRED_KEYS) {
    const value = env.get(key);
    if (!value || value.trim() === '') {
      errors.push(`Missing required variable ${key} in .env`);
    }
  }

  const deliveryMode = (env.get('STORAGE_DELIVERY_MODE') || 'proxy').trim().toLowerCase();
  if (deliveryMode !== 'proxy' && deliveryMode !== 'presigned') {
    errors.push(`STORAGE_DELIVERY_MODE=${deliveryMode} is invalid; expected "proxy" or "presigned".`);
  }

  const mode = process.env.NODE_ENV || env.get('NODE_ENV') || 'development';
  if (mode === 'production') {
    for (const [key, knownDefault] of [
      ['JWT_ACCESS_SECRET', DEV_ACCESS_SECRET],
      ['JWT_REFRESH_SECRET', DEV_REFRESH_SECRET],
    ]) {
      const value = env.get(key) || '';
      if (value.length < 32 || value === knownDefault) {
        errors.push(`${key} must be a non-default secret with at least 32 characters in production.`);
      }
    }

    const share = env.get('JWT_SHARE_SECRET')?.trim();
    if (share && (share.length < 32 || share === 'syncnote_share_link_jwt_secret_token_key_2026')) {
      errors.push('JWT_SHARE_SECRET must be a non-default secret with at least 32 characters when set in production.');
    }

    const cors = (env.get('CORS_ORIGINS') || '').trim();
    if (!cors) {
      notes.push('CORS_ORIGINS is empty; cross-origin credential requests will stay closed (same-origin reverse proxy still works).');
    } else if (cors.split(',').some((origin) => origin.trim() === '*')) {
      errors.push('CORS_ORIGINS must not contain * when credentials are enabled.');
    }

    if (deliveryMode === 'presigned') {
      const publicUrl = (env.get('MINIO_PUBLIC_URL') || '').trim();
      const endpoint = (env.get('MINIO_ENDPOINT') || '').trim().toLowerCase();
      if (!publicUrl && (endpoint === 'localhost' || endpoint === '127.0.0.1' || endpoint === 'minio')) {
        warnings.push(
          `STORAGE_DELIVERY_MODE=presigned with MINIO_ENDPOINT=${endpoint} and empty MINIO_PUBLIC_URL will produce URLs unreachable from LAN/remote browsers.`,
        );
      }
    }

    if ((env.get('TRUST_PROXY') || '').trim() === 'true') {
      notes.push('TRUST_PROXY=true trusts every proxy; restrict it to your reverse proxy network.');
    }
  } else {
    notes.push(`NODE_ENV=${mode}; production-only secret/CORS checks are skipped.`);
  }
}

function checkLayout() {
  if (!existsSync(resolve(root, 'apps/server/prisma/schema.prisma'))) {
    errors.push('apps/server/prisma/schema.prisma is missing; run pnpm install first.');
  }
  if (!existsSync(resolve(root, 'node_modules'))) {
    errors.push('node_modules is missing; run pnpm install first.');
  }
  if (!existsSync(resolve(root, 'scripts/functional-smoke.mjs'))) {
    warnings.push('scripts/functional-smoke.mjs is missing; smoke tests will not be available.');
  }
}

checkVersion();
checkEnv();
checkLayout();

notes.push('Next: pnpm --filter @syncnote/server db:generate');
notes.push('Then: docker compose up -d && pnpm --filter @syncnote/server db:deploy');
notes.push('Verify: pnpm typecheck && pnpm test && pnpm build');

for (const warning of warnings) console.warn(`WARN  ${warning}`);
for (const note of notes) console.log(`INFO  ${note}`);

if (errors.length > 0) {
  for (const error of errors) console.error(`ERROR ${error}`);
  console.error(`\nPreflight failed with ${errors.length} error(s).`);
  process.exit(1);
}

console.log('\nPreflight passed.');
