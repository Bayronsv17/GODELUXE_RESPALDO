import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadTemplate, resolvePolicy } from '../scripts/iam-policy-utils.mjs';

function assertApiAction(templateText, table, action) {
  const template = loadTemplate(templateText);
  const statement = template.Resources.DriverApiFunction.Properties.Policies.flatMap(policy =>
    template.Resources[policy.Ref].Properties.PolicyDocument.Statement);
  const resolved = resolvePolicy(statement, template);
  assert.ok(resolved.some(item => [].concat(item.Action).includes(action)
    && [].concat(item.Resource).some(arn => arn.includes(`:table/${table}`))), `Missing ${action} on ${table}`);
}

test('SAM quotes parameterized routes and grants transactional condition checks', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');

  assert.match(template, /Runtime: nodejs24\.x/);
  assert.match(template, /Path: '\/driver\/trips\/\{id\}\/claim'/);
  assert.match(template, /Path: '\/driver\/trips\/\{id\}\/transition'/);
  assert.match(template, /Path: '\/driver\/offers\/\{id\}\/decline'/);
  assert.match(template, /Action: dynamodb:ConditionCheckItem/);
  assert.match(template, /table\/\$\{ProviderTableName\}/);
  assert.match(template, /table\/\$\{OrderTableName\}/);
  assert.match(template, /table\/\$\{CarTableName\}/);
});

test('SAM applies the driver Cognito JWT authorizer by default with only four explicit public routes', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');

  assert.match(template, /DefaultAuthorizer: DriverJwtAuthorizer/);
  assert.match(template, /DriverJwtAuthorizer:[\s\S]{0,160}IdentitySource: \$request\.header\.Authorization/);
  assert.match(template, /JwtConfiguration:[\s\S]{0,100}issuer: !Ref CognitoIssuer[\s\S]{0,100}audience:[\s\S]{0,60}- !Ref DriverAppClientId/);
  assert.equal([...template.matchAll(/Authorizer: NONE/g)].length, 4);
  assert.match(template, /NearbyDrivers:[\s\S]{0,180}Authorizer: NONE/);
  assert.match(template, /WalletRedirect:[\s\S]{0,180}Authorizer: NONE/);
  assert.match(template, /StripeConnectAccountUpdated:[\s\S]{0,220}Authorizer: NONE/);
});

test('SAM exposes only the passenger driver-rating GET behind its own JWT authorizer and a read-only role', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');
  const ratingFunction = template.match(/PassengerDriverRatingFunction:[\s\S]*?\n  DriverStripeConnectWebhookFunction:/)?.[0] ?? '';

  assert.match(template, /PassengerCognitoIssuer:\s*\n\s+Type: String/);
  assert.match(template, /PassengerAppClientId:\s*\n\s+Type: String/);
  assert.match(template, /PassengerGroupName:[\s\S]{0,180}Default: ''/);
  assert.match(template, /PassengerJwtAuthorizer:[\s\S]{0,180}issuer: !Ref PassengerCognitoIssuer[\s\S]{0,100}audience:[\s\S]{0,60}- !Ref PassengerAppClientId/);
  assert.match(ratingFunction, /Handler: src\/passenger-rating-handler\.handler/);
  assert.match(ratingFunction, /Path: '\/passenger\/trips\/\{id\}\/driver-rating'[\s\S]{0,100}Authorizer: PassengerJwtAuthorizer/);
  assert.match(ratingFunction, /Method: GET/);
  assert.match(ratingFunction, /DynamoDBReadPolicy: \{ TableName: !Ref DriverTripHistoryTable \}/);
  assert.doesNotMatch(ratingFunction, /Method: POST|Authorizer: NONE|TransactWriteItems|DynamoDBCrudPolicy|DriverRatingTable|DriverAuditTable/);
  assert.doesNotMatch(template, /DRIVER_RATING_TABLE_NAME|DriverRatingTable:/);
});

test('SAM isolates DriverApp storage credentials in an authenticated-only identity pool', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');

  assert.match(template, /DriverDocumentsBucketName:\s*\n\s+Type: String/);
  assert.match(template, /DriverIdentityPool:\s*\n\s+Type: AWS::Cognito::IdentityPool/);
  assert.match(template, /AllowUnauthenticatedIdentities: false/);
  assert.match(template, /ClientId: !Ref DriverAppClientId/);
  assert.match(template, /ProviderName: !Select \[1, !Split \['https:\/\/', !Ref CognitoIssuer\]\]/);
  assert.match(template, /'cognito-identity\.amazonaws\.com:aud': !Ref DriverIdentityPool/);
  assert.match(template, /'cognito-identity\.amazonaws\.com:amr': authenticated/);
  assert.match(template, /DriverIdentityPoolRoleAttachment:\s*\n\s+Type: AWS::Cognito::IdentityPoolRoleAttachment/);
  assert.match(template, /\$\{cognito-identity\.amazonaws\.com:sub\}/);
  assert.match(template, /DriverIdentityPoolId:\s*\n\s+Description: Authenticated-only Cognito Identity Pool dedicated to DriverApp/);
  assert.match(template, /DriverAuthenticatedRoleArn:[\s\S]{0,180}Value: !GetAtt DriverAuthenticatedRole\.Arn/);
  assert.match(template, /DriverDocumentsBucketName:[\s\S]{0,140}Value: !Ref DriverDocumentsBucketName/);
  assert.match(template, /DriverDocumentsBucketRegion:[\s\S]{0,140}Value: !Ref AWS::Region/);

  const role = template.match(/DriverAuthenticatedRole:[\s\S]*?\n  DriverIdentityPoolRoleAttachment:/)?.[0] ?? '';
  assert.match(role, /s3:GetObject/);
  assert.match(role, /s3:PutObject/);
  assert.doesNotMatch(role, /s3:DeleteObject|s3:ListBucket/);
});

test('SAM owns the internal driver session table used by every function', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');

  assert.match(template, /DriverSessionTable:\s*\n\s+Type: AWS::DynamoDB::Table/);
  assert.match(template, /DRIVER_SESSION_TABLE_NAME: !Ref DriverSessionTable/);
  assert.doesNotMatch(template, /DriverSessionTableName:/);
});

test('SAM protects driver chat reads and grants the API read-only access to canonical messages', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');

  assert.match(template, /MESSAGE_TABLE_NAME: !Ref MessageTableName/);
  assertApiAction(template, 'Message-', 'dynamodb:GetItem');
  assert.match(template, /Message: \{ Type: HttpApi, Properties: \{ ApiId: !Ref DriverApi, Path: '\/driver\/trips\/\{id\}\/messages', Method: POST \} \}/);
  assert.match(template, /ListMessages: \{ Type: HttpApi, Properties: \{ ApiId: !Ref DriverApi, Path: '\/driver\/trips\/\{id\}\/messages', Method: GET \} \}/);
  assert.match(template, /SupportMessage: \{ Type: HttpApi, Properties: \{ ApiId: !Ref DriverApi, Path: \/driver\/support\/messages, Method: POST \} \}/);
  assert.match(template, /ListSupportMessages: \{ Type: HttpApi, Properties: \{ ApiId: !Ref DriverApi, Path: \/driver\/support\/messages, Method: GET \} \}/);
  assert.doesNotMatch(template, /(?:Message|ListMessages|SupportMessage|ListSupportMessages):[^\n]*Authorizer: NONE/);
});

test('SAM exposes authenticated SOS and separates private details from the shared notification', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');

  assert.match(template, /AdminNotificationTableName:\s*\n\s+Type: String/);
  assert.match(template, /ADMIN_NOTIFICATION_TABLE_NAME: !Ref AdminNotificationTableName/);
  assertApiAction(template, 'AdminNotification-', 'dynamodb:PutItem');
  assert.match(template, /DRIVER_SOS_ALERT_TABLE_NAME: !Ref DriverSOSAlertTable/);
  assertApiAction(template, 'godeluxe-driver-sandbox-DriverSOSAlertTable-', 'dynamodb:PutItem');
  assert.match(
    template,
    /DriverSOSAlertTable:\s*\n\s+Type: AWS::DynamoDB::Table[\s\S]{0,400}KeySchema: \[\{ AttributeName: alertId, KeyType: HASH \}\][\s\S]{0,120}PointInTimeRecoveryEnabled: true/,
  );
  assert.match(template, /SOSAlert: \{ Type: HttpApi, Properties: \{ ApiId: !Ref DriverApi, Path: \/driver\/emergency\/sos, Method: POST \} \}/);
  assert.doesNotMatch(template, /SOSAlert:[^\n]*Authorizer: NONE/);
});

test('SAM owns the private driver profile table with recovery and authenticated read/write routes', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');

  assert.match(template, /DRIVER_PROFILE_TABLE_NAME: !Ref DriverProfileTable/);
  assertApiAction(template, 'godeluxe-driver-sandbox-DriverProfileTable-', 'dynamodb:PutItem');
  assert.match(template, /DriverProfileRead: \{ Type: HttpApi, Properties: \{ ApiId: !Ref DriverApi, Path: \/driver\/profile, Method: GET \} \}/);
  assert.match(template, /DriverProfileWrite: \{ Type: HttpApi, Properties: \{ ApiId: !Ref DriverApi, Path: \/driver\/profile, Method: PUT \} \}/);
  assert.doesNotMatch(template, /DriverProfile(?:Read|Write):[^\n]*Authorizer: NONE/);
  assert.match(
    template,
    /DriverProfileTable:\s*\n\s+Type: AWS::DynamoDB::Table[\s\S]{0,400}KeySchema: \[\{ AttributeName: driverSub, KeyType: HASH \}\][\s\S]{0,120}PointInTimeRecoveryEnabled: true/,
  );
});

test('SAM exposes authenticated backend vehicle provisioning', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');
  assert.match(template, /DriverCarProvision: \{ Type: HttpApi, Properties: \{ ApiId: !Ref DriverApi, Path: \/driver\/car, Method: PUT \} \}/);
  assert.doesNotMatch(template, /DriverCarProvision:[^\n]*Authorizer: NONE/);
});

test('SAM provisions shared User and Provider only through authenticated onboarding', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');
  assert.match(template, /UserTableName:\s*\n\s+Type: String/);
  assert.match(template, /USER_TABLE_NAME: !Ref UserTableName/);
  assertApiAction(template, 'User-', 'dynamodb:UpdateItem');
  assert.match(template, /DriverOnboarding: \{ Type: HttpApi, Properties: \{ ApiId: !Ref DriverApi, Path: \/driver\/onboarding, Method: POST \} \}/);
  assert.doesNotMatch(template, /DriverOnboarding:[^\n]*Authorizer: NONE/);
});

test('SAM exposes the embedded Connect AccountSession route behind the default JWT authorizer', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');
  assert.match(template, /WalletConnectSession: \{ Type: HttpApi, Properties: \{ ApiId: !Ref DriverApi, Path: \/driver\/wallet\/connect-session, Method: POST \} \}/);
  assert.doesNotMatch(template, /WalletConnectSession:[^\n]*Authorizer: NONE/);
});

test('SAM dry-run wires canonical Order stream and backend-only FCM secret', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');

  assert.match(template, /OrderTableStreamArn:\s*\n\s+Type: String/);
  assert.match(template, /FcmServiceAccountSecretArn:\s*\n\s+Type: String/);
  assert.match(template, /Handler: src\/projectors\/order-push\.handler/);
  assert.match(template, /Stream: !Ref OrderTableStreamArn/);
  assert.match(template, /FunctionResponseTypes: \[ReportBatchItemFailures\]/);
  assert.match(template, /FCM_SERVICE_ACCOUNT_SECRET_ARN: !Ref FcmServiceAccountSecretArn/);
  assert.match(template, /Action: secretsmanager:GetSecretValue[\s\S]{0,80}Resource: !Ref FcmServiceAccountSecretArn/);
});

test('SAM dry-run includes guarded stream and bounded scheduled cancellation reconciliation', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');

  assert.match(template, /Handler: src\/projectors\/passenger-cancellation\.streamHandler/);
  assert.match(template, /Handler: src\/projectors\/passenger-cancellation\.sweepHandler/);
  assert.match(template, /CanonicalPassengerCancellations:[\s\S]{0,300}Stream: !Ref OrderTableStreamArn/);
  assert.match(template, /BoundedCancellationReview:[\s\S]{0,160}Type: Schedule/);
  assert.match(template, /CANCELLATION_SWEEP_LIMIT: !Ref CancellationSweepLimit/);
  assert.match(template, /CancellationSweepLimit:[\s\S]{0,100}MaxValue: 100/);
  assert.match(template, /FunctionResponseTypes: \[ReportBatchItemFailures\]/);
  assert.match(template, /dynamodb:GetRecords/);
  assert.match(template, /Description: Canonical Order stream ARN configured with NEW_AND_OLD_IMAGES/);
});

test('SAM versions internal driver balances, movements GSI, and financial stream projector', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');
  const driverApi = template.match(/DriverApiFunction:[\s\S]*?\n  DriverStripeConnectWebhookFunction:/)?.[0] ?? '';

  assert.match(template, /DRIVER_BALANCE_TABLE_NAME: !Ref DriverBalanceTable/);
  assert.match(template, /DRIVER_BALANCE_MOVEMENT_TABLE_NAME: !Ref DriverBalanceMovementTable/);
  assertApiAction(template, 'godeluxe-driver-sandbox-DriverBalanceTable-', 'dynamodb:UpdateItem');
  assertApiAction(template, 'godeluxe-driver-sandbox-DriverBalanceMovementTable-', 'dynamodb:PutItem');
  assert.match(template, /DriverBalanceTable:[\s\S]{0,500}PointInTimeRecoveryEnabled: true/);
  assert.match(template, /DriverBalanceMovementTable:[\s\S]{0,800}IndexName: byProviderAndOccurredAt/);
  assert.match(template, /Handler: src\/projectors\/financial\.handler/);
  assert.match(template, /CanonicalCompletedOrders:[\s\S]{0,500}ReportBatchItemFailures/);
  assert.match(template, /CanonicalCompletedOrders:[\s\S]{0,700}\"COMPLETED\"/);
  assert.match(template, /CanonicalCompletedOrders:[\s\S]{0,600}MaximumRetryAttempts: 3/);
  assert.match(template, /CanonicalCompletedOrders:[\s\S]{0,700}FinancialProjectionDiscardQueue\.Arn/);
  assert.match(template, /FinancialProjectionDiscardQueue:[\s\S]{0,240}MessageRetentionPeriod: 1209600[\s\S]{0,80}SqsManagedSseEnabled: true/);
  assert.match(template, /FinancialLedgerCutoverAt:[\s\S]{0,260}Orders created before this UTC timestamp remain archived/);
  assert.match(template, /FINANCIAL_LEDGER_CUTOVER_AT: !Ref FinancialLedgerCutoverAt/);
  assert.match(template, /Handler: src\/projectors\/financial-reconciliation\.handler/);
  assert.match(template, /CapturedOrderReconciliation:[\s\S]{0,260}FinancialReconciliationSchedule/);
  const reconciliationFunction = template.match(/DriverFinancialReconciliationFunction:[\s\S]*?\n  DriverWeeklyPayoutFunction:/)?.[0] ?? '';
  assert.doesNotMatch(reconciliationFunction, /ReservedConcurrentExecutions/);
});

test('SAM fails closed on Stripe configuration and schedules idempotent weekly payouts', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');

  assert.match(template, /EnableStripeConnect:[\s\S]{0,100}Default: 'true'/);
  assert.match(template, /StripeConfigurationRequiredWhenEnabled:[\s\S]{0,400}StripeSecretArn is required/);
  assert.match(template, /StripeConfigurationRequiredWhenEnabled:[\s\S]{0,500}StripeOnboardingReturnOrigins is required/);
  assert.match(template, /StripeConfigurationRequiredWhenEnabled:[\s\S]{0,700}StripeConnectWebhookSecretArn is required/);
  assert.match(template, /LegacyWalletCutoverConfirmed:[\s\S]{0,160}Default: 'false'/);
  assert.match(template, /LegacyWalletCutoverRequired:\s*\n\s+Assertions:[\s\S]{0,300}reconcile historical balances before deploying canonical wallet writers/);
  assert.doesNotMatch(template, /LegacyWalletCutoverRequired:[\s\S]{0,80}RuleCondition/);
  assert.match(template, /DriverWeeklyPayoutFunction:[\s\S]{0,160}Condition: StripeConnectEnabled/);
  const weeklyPayoutFunction = template.match(/DriverWeeklyPayoutFunction:[\s\S]*?\n  DriverSessionTable:/)?.[0] ?? '';
  assert.doesNotMatch(weeklyPayoutFunction, /ReservedConcurrentExecutions/);
  assert.match(template, /Handler: src\/projectors\/weekly-payouts\.handler/);
  assert.match(template, /WeeklyDriverPayouts:[\s\S]{0,180}Schedule: !Ref WeeklyPayoutSchedule/);
  assert.match(template, /WeeklyPayoutSchedule:[\s\S]{0,100}cron\(0 9 \? \* MON \*\)/);
  assert.match(template, /DriverWeeklyPayoutFunction:[\s\S]{0,1000}DynamoDBCrudPolicy: \{ TableName: !Ref DriverRuntimeTable \}/);
  assert.match(template, /DriverWeeklyPayoutFunction:[\s\S]{0,400}EventInvokeConfig:[\s\S]{0,220}OnFailure:[\s\S]{0,60}Type: SQS/);
  assert.match(template, /WeeklyPayoutFailureQueueUrl:[\s\S]{0,220}DriverWeeklyPayoutFunction\.DestinationQueue/);
  assert.match(template, /WeeklyDriverPayouts:[\s\S]{0,220}DeadLetterConfig:[\s\S]{0,100}WeeklyPayoutScheduleDLQ/);
  assert.match(template, /DriverWeeklyPayoutFunction:[\s\S]{0,900}DynamoDBCrudPolicy: \{ TableName: !Ref ProviderTableName \}/);
  assert.match(template, /DriverWeeklyPayoutFunction:[\s\S]{0,1500}dynamodb:ConditionCheckItem/);
  assert.doesNotMatch(template, /dynamodb:TransactWriteItems/);
  assert.match(template, /DriverWeeklyPayoutFunction:[\s\S]{0,1900}secretsmanager:GetSecretValue/);
  assert.match(template, /DriverStripeConnectWebhookFunction:[\s\S]{0,1400}StripeConnectWebhookSecretArn/);
  assert.match(template, /StripeConnectWebhookUrl:[\s\S]{0,220}\/stripe\/webhooks\/connect/);
  assert.match(template, /WalletBackupSetupIntent:[\s\S]{0,180}backup-method\/setup-intent/);
  assert.match(template, /WalletBackupSetupConfirm:[\s\S]{0,180}backup-method\/setup-confirm/);
});

test('location outbox projects canonical Car changes to AppSync subscriptions without Redis', async () => {
  const template = await readFile(new URL('../template.yaml', import.meta.url), 'utf8');
  assert.match(template, /LocationProjectorFunction:[\s\S]{0,500}Mutation\/fields\/updateCar/);
  assert.match(template, /LocationStream:[\s\S]{0,300}FunctionResponseTypes: \[ReportBatchItemFailures\]/);
  assert.doesNotMatch(template, /REDIS_URL|RedisUrl/);
});
