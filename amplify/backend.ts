import * as dotenv from 'dotenv';
dotenv.config({ path: '.env' });

import { defineBackend } from '@aws-amplify/backend';
import { CfnOutput, Duration } from 'aws-cdk-lib';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { FunctionUrlAuthType } from 'aws-cdk-lib/aws-lambda';
import { Rule, Schedule, RuleTargetInput } from 'aws-cdk-lib/aws-events';
import { LambdaFunction } from 'aws-cdk-lib/aws-events-targets';
import { Table, AttributeType, BillingMode } from 'aws-cdk-lib/aws-dynamodb';
import { Queue } from 'aws-cdk-lib/aws-sqs';
import { RemovalPolicy } from 'aws-cdk-lib';
import { auth } from './auth/resource';
import { data } from './data/resource';
import { customEmailSender } from './functions/customEmailSender/resource';
import { activateScheduledTrips } from './functions/activateScheduledTrips/resource';
import { createPaymentIntent } from './functions/createPaymentIntent/resource';
import { stripeWebhook } from './functions/stripeWebhook/resource';
import { sendSecureChatMessage } from './functions/sendSecureChatMessage/resource';
import { processWeeklyPayouts } from './functions/processWeeklyPayouts/resource';
import { captureStalePayments } from './functions/captureStalePayments/resource';

/**
 * goDeluxe — Amplify Gen 2 Backend
 *
 * Recursos:
 *  - auth: Cognito User Pool (login por email + teléfono, trigger postConfirmation)
 *  - data: AppSync + DynamoDB (modelo User, modo apiKey)
 *
 * NOTA: Storage (S3) NO se define aquí. El bucket es externo (gestionado por
 * DriverApp o por la consola AWS) y se referencia desde el cliente vía
 * Amplify.configure con AWS_S3_BUCKET / AWS_S3_REGION del .env.
 * Definir defineStorage aquí crearía un bucket nuevo y chocaría con el existente.
 *
 * postConfirmation NO se incluye aquí — ya está registrado en defineAuth.
 * Incluirlo además crea function→data que cierra el ciclo circular:
 *   auth → function → data → auth  (AppSync siempre referencia Cognito)
 * El registro del User en DynamoDB se realiza desde la app tras el primer login.
 */
export const backend = defineBackend({
	auth,
	data,
	activateScheduledTrips,
	createPaymentIntent,
	stripeWebhook,
	sendSecureChatMessage,
	processWeeklyPayouts,
	captureStalePayments,
	customEmailSender,
});

// El UserPool ya existe y UsernameAttributes no se puede actualizar.
// Esta override evita que CloudFormation intente modificar la propiedad.
const cfnUserPool = backend.auth.resources.cfnResources as {
	cfnCfnUserPool?: {
		addPropertyOverride: (path: string, value: unknown) => void;
	};
};
cfnUserPool.cfnCfnUserPool?.addPropertyOverride('UsernameAttributes', undefined);

// Agregar phone_number como AliasAttribute para permitir login por teléfono
// sin modificar UsernameAttributes (que es inmutable en pools existentes).
cfnUserPool.cfnCfnUserPool?.addPropertyOverride('AliasAttributes', ['phone_number']);

// AppSync usa el pool compartido de pasajeros (no el Gen2).
// Los tokens vienen del pool definido en .env, no del pool propio del Gen2.
const PASSENGER_USER_POOL_ID = process.env.AMPLIFY_AUTH_USER_POOL_ID;
const PASSENGER_CLIENT_ID = process.env.COGNITO_PASSENGER_CLIENT_ID || process.env.AMPLIFY_AUTH_USER_POOL_CLIENT_ID;

if (!PASSENGER_USER_POOL_ID) {
	throw new Error('Falta AMPLIFY_AUTH_USER_POOL_ID en .env para configurar AppSync y Lambda de pagos');
}
if (!PASSENGER_CLIENT_ID) {
	throw new Error('Falta COGNITO_PASSENGER_CLIENT_ID en .env para configurar AppSync y Lambda de pagos');
}

const cfnGraphqlApi = backend.data.resources.cfnResources as {
	cfnGraphqlApi?: {
		addPropertyOverride: (path: string, value: unknown) => void;
	};
};
cfnGraphqlApi.cfnGraphqlApi?.addPropertyOverride('UserPoolConfig', {
	UserPoolId: PASSENGER_USER_POOL_ID,
	DefaultAction: 'ALLOW',
	AppIdClientRegex: PASSENGER_CLIENT_ID,
});

// Permisos SES para el Lambda customEmailSender
backend.customEmailSender.resources.lambda.grantPrincipal.addToPrincipalPolicy(
  new PolicyStatement({
    actions: ['ses:SendEmail', 'ses:SendRawEmail'],
    resources: ['*'],
  }),
);

// Permiso KMS Decrypt para que la Lambda pueda desencriptar el evento de Cognito
// (el User Pool compartido tiene LambdaConfig.KMSKeyID configurado)
if (process.env.COGNITO_KMS_KEY_ARN) {
  backend.customEmailSender.resources.lambda.grantPrincipal.addToPrincipalPolicy(
    new PolicyStatement({
      actions: ['kms:Decrypt'],
      resources: [process.env.COGNITO_KMS_KEY_ARN],
    }),
  );
}

// Forzar las env vars de la Lambda desde aquí (después de dotenv.config),
// porque resource.ts las lee en import-time antes de que .env exista.
const cfnCustomEmailSenderResources =
  backend.customEmailSender.resources.cfnResources as {
    cfnFunction?: {
      addPropertyOverride: (path: string, value: string) => void;
    };
  };

if (process.env.SES_FROM_EMAIL) {
  cfnCustomEmailSenderResources.cfnFunction?.addPropertyOverride(
    'Environment.Variables.FROM_EMAIL',
    process.env.SES_FROM_EMAIL,
  );
}
if (process.env.SES_REPLY_TO) {
  cfnCustomEmailSenderResources.cfnFunction?.addPropertyOverride(
    'Environment.Variables.REPLY_TO',
    process.env.SES_REPLY_TO,
  );
}
if (process.env.COGNITO_KMS_KEY_ARN) {
  cfnCustomEmailSenderResources.cfnFunction?.addPropertyOverride(
    'Environment.Variables.COGNITO_KMS_KEY_ARN',
    process.env.COGNITO_KMS_KEY_ARN,
  );
}



const schedulerStack = backend.createStack('scheduledTripsScheduler');

const graphqlApiArn = backend.data.resources.graphqlApi.arn;
const cfnDataResources = backend.data.resources.cfnResources as {
	cfnGraphqlApi?: {
		attrGraphQlUrl?: string;
	};
	cfnApiKey?: {
		attrApiKey?: string;
	};
};
const graphqlApiUrl = cfnDataResources.cfnGraphqlApi?.attrGraphQlUrl ?? '';

const cfnActivateScheduledTripsResources =
	backend.activateScheduledTrips.resources.cfnResources as {
		cfnFunction?: {
			addPropertyOverride: (path: string, value: string) => void;
		};
	};

cfnActivateScheduledTripsResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.GRAPHQL_ENDPOINT',
	graphqlApiUrl,
);
cfnActivateScheduledTripsResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.GRAPHQL_API_KEY',
	cfnDataResources.cfnApiKey?.attrApiKey ?? '',
);
cfnActivateScheduledTripsResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.EVENT_BUS_NAME',
	'default',
);

backend.activateScheduledTrips.resources.lambda.grantPrincipal.addToPrincipalPolicy(
	new PolicyStatement({
		actions: ['appsync:GraphQL'],
		resources: [`${graphqlApiArn}/*`],
	}),
);

backend.activateScheduledTrips.resources.lambda.grantPrincipal.addToPrincipalPolicy(
	new PolicyStatement({
		actions: ['events:PutEvents'],
		resources: ['*'],
	}),
);

const cfnStripeWebhookResources =
	backend.stripeWebhook.resources.cfnResources as {
		cfnFunction?: {
			addPropertyOverride: (path: string, value: string) => void;
		};
	};

cfnStripeWebhookResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.GRAPHQL_ENDPOINT',
	graphqlApiUrl,
);
cfnStripeWebhookResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.GRAPHQL_API_KEY',
	cfnDataResources.cfnApiKey?.attrApiKey ?? '',
);

const cfnCreatePaymentIntentResources =
	backend.createPaymentIntent.resources.cfnResources as {
		cfnFunction?: {
			addPropertyOverride: (path: string, value: string) => void;
		};
	};

// La Lambda de pagos valida tokens del Cognito compartido de pasajeros
// (no del User Pool Gen2 propio de este backend).
cfnCreatePaymentIntentResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.COGNITO_USER_POOL_ID',
	PASSENGER_USER_POOL_ID,
);
cfnCreatePaymentIntentResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.COGNITO_USER_POOL_CLIENT_ID',
	PASSENGER_CLIENT_ID,
);
cfnCreatePaymentIntentResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.GRAPHQL_ENDPOINT',
	graphqlApiUrl,
);
cfnCreatePaymentIntentResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.GRAPHQL_API_KEY',
	cfnDataResources.cfnApiKey?.attrApiKey ?? '',
);
cfnCreatePaymentIntentResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.PAYMENTS_ALLOWED_ORIGINS',
	process.env.PAYMENTS_ALLOWED_ORIGINS ?? '',
);
cfnCreatePaymentIntentResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.CANCEL_PENALTY_BPS',
	process.env.CANCEL_PENALTY_BPS ?? '',
);

// ─── sendSecureChatMessage Configuration ──────────────────────────────────
const cfnSendSecureChatMessageResources =
	backend.sendSecureChatMessage.resources.cfnResources as {
		cfnFunction?: {
			addPropertyOverride: (path: string, value: string) => void;
		};
	};

// Obtener nombres de tablas DynamoDB
const messageTableName = backend.data.resources.tables.Message?.tableName ?? 'Message';
const orderTableName = backend.data.resources.tables.Order?.tableName ?? 'Order';

cfnSendSecureChatMessageResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.MESSAGE_TABLE_NAME',
	messageTableName,
);
cfnSendSecureChatMessageResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.ORDER_TABLE_NAME',
	orderTableName,
);

// Otorgar permisos de lectura a Order y escritura a Message
backend.sendSecureChatMessage.resources.lambda.grantPrincipal.addToPrincipalPolicy(
	new PolicyStatement({
		actions: ['dynamodb:GetItem', 'dynamodb:Query'],
		resources: [backend.data.resources.tables.Order?.tableArn ?? 'arn:aws:dynamodb:*:*:table/Order'],
	}),
);

backend.sendSecureChatMessage.resources.lambda.grantPrincipal.addToPrincipalPolicy(
	new PolicyStatement({
		actions: ['dynamodb:PutItem'],
		resources: [backend.data.resources.tables.Message?.tableArn ?? 'arn:aws:dynamodb:*:*:table/Message'],
	}),
);

const createPaymentIntentFunctionUrl = backend.createPaymentIntent.resources.lambda.addFunctionUrl({
	authType: FunctionUrlAuthType.NONE,
});

// DynamoDB table for per-user rate limiting on payment actions
const rateLimitTable = new Table(backend.stack, 'RateLimitTable', {
	partitionKey: { name: 'pk', type: AttributeType.STRING },
	sortKey: { name: 'sk', type: AttributeType.NUMBER },
	billingMode: BillingMode.PAY_PER_REQUEST,
	timeToLiveAttribute: 'ttl',
	removalPolicy: RemovalPolicy.DESTROY,
});

// Inject table name into the Lambda environment
cfnCreatePaymentIntentResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.RATE_LIMIT_TABLE_NAME',
	rateLimitTable.tableName,
);

// Grant the Lambda access to read/write the rate limit table
backend.createPaymentIntent.resources.lambda.grantPrincipal.addToPrincipalPolicy(
	new PolicyStatement({
		actions: ['dynamodb:Query', 'dynamodb:PutItem'],
		resources: [rateLimitTable.tableArn],
	}),
);

new CfnOutput(backend.stack, 'CreatePaymentIntentFunctionUrl', {
	value: createPaymentIntentFunctionUrl.url,
	description: 'Public URL for creating Stripe payment intents.',
});

// Stripe webhook URL: must stay NONE because Stripe sends webhook events
// with Stripe-Signature verification (not IAM SigV4).
const stripeWebhookFunctionUrl = backend.stripeWebhook.resources.lambda.addFunctionUrl({
	authType: FunctionUrlAuthType.NONE,
});

// Dead Letter Queue for webhook events that fail after max retries
const webhookDLQ = new Queue(backend.stack, 'WebhookDeadLetterQueue', {
	retentionPeriod: Duration.days(14),
});

// Inject DLQ queue URL into the webhook Lambda environment (uses existing cfnStripeWebhookResources)
cfnStripeWebhookResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.WEBHOOK_DLQ_URL',
	webhookDLQ.queueUrl,
);

// Grant the webhook Lambda permission to send messages to the DLQ
webhookDLQ.grantSendMessages(backend.stripeWebhook.resources.lambda);

new CfnOutput(backend.stack, 'StripeWebhookFunctionUrl', {
	value: stripeWebhookFunctionUrl.url,
	description: 'Public URL for receiving Stripe webhook events.',
});

new CfnOutput(backend.stack, 'WebhookDeadLetterQueueUrl', {
	value: webhookDLQ.queueUrl,
	description: 'SQS DLQ for failed webhook events.',
});

new CfnOutput(backend.stack, 'WebhookDeadLetterQueueArn', {
	value: webhookDLQ.queueArn,
	description: 'SQS DLQ ARN for failed webhook events.',
});

const activateScheduledTripsRule = new Rule(schedulerStack, 'ActivateScheduledTripsEveryMinuteRule', {
	description: 'Activates due scheduled trips every minute.',
	schedule: Schedule.rate(Duration.minutes(1)),
});

activateScheduledTripsRule.addTarget(
	new LambdaFunction(backend.activateScheduledTrips.resources.lambda),
);

// ─── processWeeklyPayouts Configuration ──────────────────────────────────
const cfnProcessWeeklyPayoutsResources =
	backend.processWeeklyPayouts.resources.cfnResources as {
		cfnFunction?: {
			addPropertyOverride: (path: string, value: string) => void;
		};
	};

cfnProcessWeeklyPayoutsResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.GRAPHQL_ENDPOINT',
	graphqlApiUrl,
);
cfnProcessWeeklyPayoutsResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.GRAPHQL_API_KEY',
	cfnDataResources.cfnApiKey?.attrApiKey ?? '',
);
cfnProcessWeeklyPayoutsResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.PLATFORM_FEE_BPS',
	process.env.PLATFORM_FEE_BPS ?? '',
);

backend.processWeeklyPayouts.resources.lambda.grantPrincipal.addToPrincipalPolicy(
	new PolicyStatement({
		actions: ['appsync:GraphQL'],
		resources: [`${graphqlApiArn}/*`],
	}),
);

const weeklyPayoutsRule = new Rule(schedulerStack, 'WeeklyPayoutsRule', {
	description: 'Processes weekly driver payouts every Monday at 00:00 UTC',
	schedule: Schedule.cron({ minute: '0', hour: '0', weekDay: 'MON' }),
});

weeklyPayoutsRule.addTarget(
	new LambdaFunction(backend.processWeeklyPayouts.resources.lambda),
);

// ─── captureStalePayments Configuration ──────────────────────────────────
const cfnCaptureStalePaymentsResources =
	backend.captureStalePayments.resources.cfnResources as {
		cfnFunction?: {
			addPropertyOverride: (path: string, value: string) => void;
		};
	};

const searchExpiryCutover = process.env.SEARCH_EXPIRY_CUTOVER_AT?.trim();
if (searchExpiryCutover) {
	if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(searchExpiryCutover)
		|| !Number.isFinite(Date.parse(searchExpiryCutover))) throw new Error('SEARCH_EXPIRY_CUTOVER_AT must be a UTC ISO timestamp');
	for (const resources of [cfnCreatePaymentIntentResources, cfnCaptureStalePaymentsResources]) {
		resources.cfnFunction?.addPropertyOverride('Environment.Variables.SEARCH_EXPIRY_CUTOVER_AT', searchExpiryCutover);
	}
}

cfnCaptureStalePaymentsResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.GRAPHQL_ENDPOINT',
	graphqlApiUrl,
);
cfnCaptureStalePaymentsResources.cfnFunction?.addPropertyOverride(
	'Environment.Variables.GRAPHQL_API_KEY',
	cfnDataResources.cfnApiKey?.attrApiKey ?? '',
);

backend.captureStalePayments.resources.lambda.grantPrincipal.addToPrincipalPolicy(
	new PolicyStatement({
		actions: ['appsync:GraphQL'],
		resources: [`${graphqlApiArn}/*`],
	}),
);

const captureStaleRule = new Rule(schedulerStack, 'CaptureStalePaymentsRule', {
	description: 'Captures stale payment intents for completed orders every 5 minutes',
	schedule: Schedule.rate(Duration.minutes(5)),
});

captureStaleRule.addTarget(
	new LambdaFunction(backend.captureStalePayments.resources.lambda),
);

// A separate rule recovers expired searches without changing completed-trip capture timing.
const searchExpiryRule = new Rule(schedulerStack, 'SearchExpiryEveryMinuteRule', {
	description: 'Releases holds for unassigned searches whose 90-second deadline elapsed',
	schedule: Schedule.rate(Duration.minutes(1)),
});
searchExpiryRule.addTarget(new LambdaFunction(backend.captureStalePayments.resources.lambda, {
	event: RuleTargetInput.fromObject({ source: 'godeluxe.search-expiry' }),
}));
