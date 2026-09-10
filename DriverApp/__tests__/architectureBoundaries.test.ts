import fs from 'node:fs';
import path from 'node:path';

const LAYER_DIRECTORIES = [
  path.resolve(__dirname, '..', 'src', 'screens'),
  path.resolve(__dirname, '..', 'src', 'hooks'),
  path.resolve(__dirname, '..', 'src', 'app'),
];

const SCREENS_ROOT = path.resolve(__dirname, '..', 'src', 'screens');

const IMPORT_SOURCE_PATTERN = /(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;

const listSourceFiles = (root: string): string[] => fs.readdirSync(root, { withFileTypes: true }).flatMap(entry => {
  const absolutePath = path.join(root, entry.name);
  if (entry.isDirectory()) {
    return entry.name === '__tests__' ? [] : listSourceFiles(absolutePath);
  }
  return /\.tsx?$/.test(entry.name) ? [absolutePath] : [];
});

const isForbiddenInfrastructureImport = (source: string): boolean => {
  const normalized = source.replace(/\\/g, '/').toLowerCase();
  return normalized.includes('amplifyconfig') ||
    normalized === 'aws-amplify' ||
    normalized.startsWith('aws-amplify/') ||
    normalized.startsWith('@aws-sdk/') ||
    normalized === 'graphql' ||
    normalized === 'graphql-tag' ||
    normalized.includes('/graphql/') ||
    normalized.endsWith('/graphql') ||
    normalized === 'stripe' ||
    normalized.startsWith('@stripe/');
};

describe('architecture boundaries', () => {
  it('keeps screens and hooks behind services for AWS, AppSync, GraphQL, and Stripe', () => {
    const violations: string[] = [];
    const appEntry = path.resolve(__dirname, '..', 'src', 'App.tsx');
    const boundaryFiles = [...LAYER_DIRECTORIES.flatMap(listSourceFiles), appEntry];

    boundaryFiles.forEach(file => {
      const sourceText = fs.readFileSync(file, 'utf8');
      for (const match of sourceText.matchAll(IMPORT_SOURCE_PATTERN)) {
        const importSource = match[1];
        if (isForbiddenInfrastructureImport(importSource)) {
          violations.push(`${path.relative(path.resolve(__dirname, '..'), file)} -> ${importSource}`);
        }
      }
    });

    expect(violations).toEqual([]);
  });

  it('keeps direct network calls out of screens, hooks, App, and DriverShell', () => {
    const projectRoot = path.resolve(__dirname, '..');
    const appEntry = path.join(projectRoot, 'src', 'App.tsx');
    const violations = [...LAYER_DIRECTORIES.flatMap(listSourceFiles), appEntry]
      .filter(file => /\b(?:fetch|XMLHttpRequest)\s*\(/.test(fs.readFileSync(file, 'utf8')))
      .map(file => path.relative(projectRoot, file).replace(/\\/g, '/'));

    expect(violations).toEqual([]);
  });

  it('prevents new service imports from the screen layer', () => {
    const projectRoot = path.resolve(__dirname, '..');
    const serviceImports: string[] = [];

    listSourceFiles(SCREENS_ROOT).forEach(file => {
      const sourceText = fs.readFileSync(file, 'utf8');
      for (const match of sourceText.matchAll(IMPORT_SOURCE_PATTERN)) {
        const importSource = match[1].replace(/\\/g, '/');
        if (/(^|\/)services(?:\/|$)/.test(importSource)) {
          serviceImports.push(`${path.relative(projectRoot, file).replace(/\\/g, '/')} -> ${importSource}`);
        }
      }
    });

    expect(serviceImports).toEqual([]);
  });

  it('keeps generated AppSync API-key configuration out of the mobile bundle', () => {
    const projectRoot = path.resolve(__dirname, '..');
    const forbiddenGeneratedFiles = [
      'src/amplifyconfiguration.json',
      'src/aws-exports.js',
      'amplify_outputs.json',
    ];
    expect(forbiddenGeneratedFiles.filter(file => fs.existsSync(path.join(projectRoot, file)))).toEqual([]);

    const leakedKeys = listSourceFiles(path.join(projectRoot, 'src')).filter(file => {
      const sourceText = fs.readFileSync(file, 'utf8');
      return /\bda2-[a-z0-9]{8,}\b/i.test(sourceText)
        || /aws_appsync_authenticationType[\s\S]{0,80}API_KEY/i.test(sourceText);
    });
    expect(leakedKeys).toEqual([]);

    const babelConfig = fs.readFileSync(path.join(projectRoot, 'babel.config.js'), 'utf8');
    expect(babelConfig).toContain("blocklist: ['AMPLIFY_APPSYNC_API_KEY', 'AMPLIFY_DATA_API_KEY']");
  });

  it('accepts only canonical mobile backend configuration names', () => {
    const projectRoot = path.resolve(__dirname, '..');
    const runtimeConfig = fs.readFileSync(path.join(projectRoot, 'src', 'config', 'env.ts'), 'utf8');
    const babelConfig = fs.readFileSync(path.join(projectRoot, 'babel.config.js'), 'utf8');
    const exampleConfig = fs.readFileSync(path.join(projectRoot, '.env.example'), 'utf8');
    const activeConfig = `${runtimeConfig}\n${babelConfig}\n${exampleConfig}`;

    expect(activeConfig).not.toMatch(/\bREST_MAIN_BASE_URL\b/);
    expect(activeConfig).not.toMatch(/\bAMPLIFY_(?:USER_POOL_ID|USER_POOL_WEB_CLIENT_ID|COGNITO_IDENTITY_POOL_ID|APPSYNC_GRAPHQL_ENDPOINT|APPSYNC_REGION|S3_BUCKET|S3_BUCKET_REGION)\b/);
  });

  it('does not restore the legacy AppSync mutation replay layer', () => {
    const projectRoot = path.resolve(__dirname, '..');
    const connectivityStore = fs.readFileSync(
      path.join(projectRoot, 'src', 'store', 'useOfflineQueueStore.ts'),
      'utf8',
    );

    expect(fs.existsSync(path.join(projectRoot, 'src', 'services', 'restOrderService.ts'))).toBe(false);
    expect(fs.existsSync(path.join(projectRoot, 'src', 'services', 'tripLifecycleService.ts'))).toBe(false);
    expect(fs.existsSync(path.join(projectRoot, 'src', 'hooks', 'useOrderManagement.ts'))).toBe(false);
    expect(connectivityStore).not.toMatch(/\benqueue\s*:/);
    expect(connectivityStore).not.toMatch(/\bprocessQueue\s*:/);
    expect(connectivityStore).not.toContain("import('../services/amplifyDataService')");

    const sharedAdapter = fs.readFileSync(
      path.join(projectRoot, 'src', 'services', 'amplifyDataService.ts'),
      'utf8',
    );
    expect(sharedAdapter).not.toMatch(/export const (?:updateDriverCar|updateDriverLocation|updateOrderData|fetchNewOrders|recordDriverOrderDecline)/);
    expect(sharedAdapter).not.toMatch(/export const createDriverCar/);

    expect(fs.existsSync(path.join(projectRoot, 'src', 'graphql', 'mutations.ts'))).toBe(false);
  });

  it('keeps session tokens and unsupported Provider fields out of GraphQL documents', () => {
    const projectRoot = path.resolve(__dirname, '..');
    const documents = ['subscriptions.ts']
      .map(file => fs.readFileSync(path.join(projectRoot, 'src', 'graphql', file), 'utf8'))
      .join('\n');
    expect(documents).not.toMatch(/\b(?:fcmToken|activeSessionId|activeSessionStartedAt|activeSessionLastSeenAt|activeSessionExpiresAt)\b/);
    expect(documents).not.toMatch(/\b(?:vehicleBrand|vehicleYear|inePhotoUri|licenseNumber|autoColor)\b/);

    const chatService = fs.readFileSync(
      path.join(projectRoot, 'src', 'services', 'chatMessagingService.ts'),
      'utf8',
    );
    expect(chatService).toContain('listDriverMessages');
    expect(chatService).not.toMatch(/authClient|onCreateMessage|listMessagesByOrder/);
  });

  it('keeps driver balances backend-authoritative', () => {
    const projectRoot = path.resolve(__dirname, '..');
    const orderStore = fs.readFileSync(path.join(projectRoot, 'src', 'store', 'useOrderStore.ts'), 'utf8');
    const tripActions = fs.readFileSync(path.join(projectRoot, 'src', 'hooks', 'useTripActions.ts'), 'utf8');
    const homeMetrics = fs.readFileSync(path.join(projectRoot, 'src', 'hooks', 'useDriverHomeMetrics.ts'), 'utf8');

    expect(orderStore).not.toMatch(/persistDailyEarnings|restoreDailyEarnings|totalEarnings|totalHours|totalTrips/);
    expect(tripActions).not.toMatch(/setTotalEarnings|fareTotal\s*\?\?/);
    expect(homeMetrics).toContain('getDriverWallet');
    expect(homeMetrics).not.toContain('amplifyDataService');
  });

  it('keeps SOS identity and AdminNotification creation backend-authoritative', () => {
    const projectRoot = path.resolve(__dirname, '..');
    const emergencyService = fs.readFileSync(
      path.join(projectRoot, 'src', 'services', 'emergencyService.ts'),
      'utf8',
    );

    expect(emergencyService).toContain('createDriverSOSAlert');
    expect(emergencyService).not.toMatch(/createAdminNotification|authClient|graphql/i);
    expect(emergencyService).not.toMatch(/driverUserId|driverName|providerId/);
  });

  it('never persists registration PII or regulatory documents in public/plaintext storage', () => {
    const projectRoot = path.resolve(__dirname, '..');
    const registration = fs.readFileSync(path.join(projectRoot, 'src', 'hooks', 'useDriverRegistration.ts'), 'utf8');
    const upload = fs.readFileSync(path.join(projectRoot, 'src', 'services', 'documentUploadService.ts'), 'utf8');
    const secureStorage = fs.readFileSync(path.join(projectRoot, 'src', 'utils', 'secureStorage.ts'), 'utf8');

    expect(registration).not.toContain("from '@react-native-async-storage/async-storage'");
    expect(registration).toContain('saveSecureData');
    expect(upload).not.toMatch(/['"]public\//);
    expect(upload).toContain("field === 'profilePhotoUri' ? 'protected' : 'private'");
    expect(secureStorage).not.toMatch(/catch[\s\S]{0,120}AsyncStorage\.setItem/);
  });

  it('keeps financial snapshots encrypted and signed document URLs memory-only', () => {
    const projectRoot = path.resolve(__dirname, '..');
    const walletStore = fs.readFileSync(path.join(projectRoot, 'src', 'store', 'useWalletStore.ts'), 'utf8');
    const s3Image = fs.readFileSync(path.join(projectRoot, 'src', 'components', 'S3Image.tsx'), 'utf8');

    expect(walletStore).toContain('saveSecureData');
    expect(walletStore).not.toContain("from '@react-native-async-storage/async-storage'");
    expect(s3Image).not.toContain('AsyncStorage');
    expect(s3Image).not.toMatch(/saveDiskCache|loadDiskCache/);
  });
});
