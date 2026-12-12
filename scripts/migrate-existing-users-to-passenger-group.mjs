/**
 * Script de migración: asigna el grupo `Passenger` a todos los usuarios
 * existentes en el User Pool de Cognito que aún no lo tengan.
 *
 * Cognito solo ejecuta el trigger `postConfirmation` cuando un usuario
 * confirma su cuenta. Los usuarios creados antes del deploy de la Fase 1
 * no tienen el grupo `Passenger` asignado. Este script los alcanza.
 *
 * Uso:
 *   node scripts/migrate-existing-users-to-passenger-group.mjs [--dry-run]
 *
 * Requisitos:
 *   - El backend Amplify debe estar desplegado (para que el grupo "Passenger"
 *     exista en Cognito). Si ves error "Group not found", despliega primero:
 *       npx ampx sandbox   o   npm run ampx:sandbox:once
 *   - AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY (o AWS_PROFILE / rol)
 *   - AMPLIFY_AUTH_USER_POOL_ID en .env
 *   - Permisos IAM: cognito-idp:ListUsers, cognito-idp:AdminListGroupsForUser,
 *     cognito-idp:AdminAddUserToGroup
 */

import { readFileSync } from 'fs';
import { CognitoIdentityProviderClient, paginateListUsers, AdminListGroupsForUserCommand, AdminAddUserToGroupCommand } from '@aws-sdk/client-cognito-identity-provider';

// ── Config ──────────────────────────────────────────────────────────────────
const DRY_RUN = process.argv.includes('--dry-run');
const GROUP_NAME = 'Passenger';
const BATCH_SIZE = 60; // Cognito max per ListUsers page

// ── Cargar .env ─────────────────────────────────────────────────────────────
const envPath = new URL('../.env', import.meta.url).pathname;
const env = Object.fromEntries(
  readFileSync(envPath, 'utf8')
    .split('\n')
    .filter(line => line.includes('=') && !line.startsWith('#'))
    .map(line => {
      const idx = line.indexOf('=');
      return [line.slice(0, idx).trim(), line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '')];
    }),
);

const userPoolId = process.env.AMPLIFY_AUTH_USER_POOL_ID || env.AMPLIFY_AUTH_USER_POOL_ID;
if (!userPoolId) {
  console.error('Falta AMPLIFY_AUTH_USER_POOL_ID en .env');
  process.exit(1);
}

// ── Cliente Cognito ─────────────────────────────────────────────────────────

const AWS_REGION = 'us-east-1';

const client = new CognitoIdentityProviderClient({ region: AWS_REGION });

// ── Helpers ─────────────────────────────────────────────────────────────────

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Obtiene los grupos de un usuario. Devuelve un Set de nombres de grupo.
 */
const getUserGroups = async (username) => {
  const groups = new Set();
  let nextToken;

  do {
    const command = new AdminListGroupsForUserCommand({
      UserPoolId: userPoolId,
      Username: username,
      NextToken: nextToken,
      Limit: BATCH_SIZE,
    });
    const response = await client.send(command);
    (response.Groups ?? []).forEach((g) => {
      if (g.GroupName) groups.add(g.GroupName);
    });
    nextToken = response.NextToken;
  } while (nextToken);

  return groups;
};

/**
 * Agrega un usuario al grupo Passenger.
 */
const addUserToPassengerGroup = async (username) => {
  await client.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: userPoolId,
      Username: username,
      GroupName: GROUP_NAME,
    }),
  );
};

// ── Main ────────────────────────────────────────────────────────────────────

let migratedCount = 0;
let alreadyInGroupCount = 0;
let errorCount = 0;
let totalUsers = 0;

console.log(`Migración al grupo "${GROUP_NAME}" en User Pool ${userPoolId}`);
if (DRY_RUN) {
  console.log('Modo: 🏜️ DRY RUN — no se realizarán cambios');
}
console.log('');

// Paginar todos los usuarios
const paginatorConfig = {
  client,
  pageSize: BATCH_SIZE,
};

const paginator = paginateListUsers(paginatorConfig, {
  UserPoolId: userPoolId,
  Limit: BATCH_SIZE,
});

for await (const page of paginator) {
  const users = page.Users ?? [];

  for (const user of users) {
    totalUsers++;
    const username = user.Username;
    if (!username) continue;

    const email = user.Attributes?.find((a) => a.Name === 'email')?.Value ?? 'sin email';
    const status = user.UserStatus ?? 'UNKNOWN';
    const enabled = user.Enabled ?? false;

    if (!enabled) {
      console.log(`[SKIP] ${username.padEnd(36)} ${email.padEnd(30)} usuario deshabilitado`);
      continue;
    }

    try {
      const groups = await getUserGroups(username);

      if (groups.has(GROUP_NAME)) {
        alreadyInGroupCount++;
        continue;
      }

      if (DRY_RUN) {
        console.log(`[DRY]  ${username.padEnd(36)} ${email.padEnd(30)} status: ${status} → se agregaría al grupo ${GROUP_NAME}`);
        migratedCount++;
        continue;
      }

      await addUserToPassengerGroup(username);
      migratedCount++;
      console.log(`[OK]   ${username.padEnd(36)} ${email.padEnd(30)} status: ${status} → agregado a ${GROUP_NAME}`);
    } catch (err) {
      errorCount++;
      if (err.message === 'Group not found.') {
        console.error(`[FAIL] ${username.padEnd(36)} ${email.padEnd(30)} error: ${err.message}`);
        if (errorCount === 1) {
          console.warn('');
          console.warn('⚠️  El grupo "Passenger" no existe en el User Pool.');
          console.warn('   Debes desplegar el backend Amplify primero para que CloudFormation cree los grupos:');
          console.warn('     npx ampx sandbox');
          console.warn('');
        }
      } else {
        console.error(`[FAIL] ${username.padEnd(36)} ${email.padEnd(30)} error: ${err.message}`);
      }
    }

    // Pequeña pausa para no exceder throttling de Cognito (30 rps aprox.)
    if (totalUsers % 10 === 0) {
      await sleep(200);
    }
  }
}

// ── Resumen ─────────────────────────────────────────────────────────────────
console.log('');
console.log('────────────────────────────────────────');
console.log(`Total usuarios procesados:  ${totalUsers}`);
console.log(`Ya en grupo "${GROUP_NAME}":   ${alreadyInGroupCount}`);
if (DRY_RUN) {
  console.log(`Se agregarían (dry-run):    ${migratedCount}`);
} else {
  console.log(`Agregados a "${GROUP_NAME}":   ${migratedCount}`);
}
console.log(`Errores:                    ${errorCount}`);
console.log('────────────────────────────────────────');
