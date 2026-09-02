import {
  PinpointSMSVoiceV2Client,
  SendNotifyTextMessageCommand,
} from "@aws-sdk/client-pinpoint-sms-voice-v2";
import {
  buildClient,
  CommitmentPolicy,
  KmsKeyringNode,
} from "@aws-crypto/client-node";

const SERVICE_NAME = "cognito-aws-notify-sms";

const NUMERIC_CODE_TRIGGER_SOURCES = new Set([
  "CustomSMSSender_SignUp",
  "CustomSMSSender_ForgotPassword",
  "CustomSMSSender_ResendCode",
  "CustomSMSSender_VerifyUserAttribute",
  "CustomSMSSender_UpdateUserAttribute",
  "CustomSMSSender_Authentication",
]);

const MEXICO_E164_PATTERN = /^\+52\d{10}$/;
const NUMERIC_CODE_PATTERN = /^\d{6,8}$/;
// Cognito authentication challenges expire after 3 minutes by default. Drop
// messages that spend more than 2 minutes in transit so a stale OTP isn't
// delivered with almost no time left to enter it.
const DEFAULT_TTL_SECONDS = 120;
const MIN_TTL_SECONDS = 5;
const MAX_TTL_SECONDS = 259_200;

const notifyClient = new PinpointSMSVoiceV2Client({});
const { decrypt } = buildClient(
  CommitmentPolicy.REQUIRE_ENCRYPT_ALLOW_DECRYPT
);

export const handler = createHandler();

/**
 * Dependency injection keeps the Cognito flow unit-testable without KMS or
 * AWS End User Messaging network calls.
 */
export function createHandler({
  decryptCode = decryptCognitoCode,
  sendNotifyTextMessage = sendWithAwsNotify,
  env = process.env,
  logger = console,
} = {}) {
  return async (event) => {
    const triggerSource = safeTriggerSource(event?.triggerSource);
    let stage = "configuration";

    try {
      const config = getConfig(env);
      stage = "validation";

      const phoneNumber = event?.request?.userAttributes?.phone_number;
      const encryptedCode = event?.request?.code;

      if (
        !NUMERIC_CODE_TRIGGER_SOURCES.has(event?.triggerSource) ||
        event?.request?.type !== "customSMSSenderRequestV1" ||
        typeof phoneNumber !== "string" ||
        !MEXICO_E164_PATTERN.test(phoneNumber) ||
        !isDestinationAllowed(phoneNumber, config.allowedDestinations) ||
        typeof encryptedCode !== "string" ||
        encryptedCode.length === 0
      ) {
        throw new Error("invalid-cognito-event");
      }

      stage = "decryption";
      const code = await decryptCode({
        encryptedCode,
        cognitoKmsKeyArn: config.cognitoKmsKeyArn,
      });

      if (
        typeof code !== "string" ||
        !NUMERIC_CODE_PATTERN.test(code.trim())
      ) {
        throw new Error("empty-cognito-code");
      }

      stage = "delivery";
      await sendNotifyTextMessage({
        notifyConfigurationId: config.notifyConfigurationId,
        notifyTemplateId: config.notifyTemplateId,
        destinationPhoneNumber: phoneNumber,
        code: code.trim(),
        timeToLive: config.timeToLive,
        triggerSource,
      });

      logger.info(
        JSON.stringify({
          service: SERVICE_NAME,
          outcome: "sent",
          triggerSource,
        })
      );

      // Cognito CustomSMSSender doesn't require response fields.
      return undefined;
    } catch (error) {
      // Do not log the source error: AWS errors can contain request values.
      logger.error(
        JSON.stringify({
          service: SERVICE_NAME,
          outcome: "failed",
          triggerSource,
          stage,
          ...safeErrorDiagnostics(error),
        })
      );

      // Keep the error returned to Cognito free of the phone number and OTP.
      throw new Error("OTP_DELIVERY_FAILED");
    }
  };
}

export function getConfig(env = process.env) {
  return {
    notifyConfigurationId: required(
      env.AWS_NOTIFY_CONFIGURATION_ID,
      "AWS_NOTIFY_CONFIGURATION_ID"
    ),
    // When omitted, AWS Notify resolves the configuration's default template.
    notifyTemplateId: optional(env.AWS_NOTIFY_TEMPLATE_ID),
    cognitoKmsKeyArn: required(
      env.COGNITO_KMS_KEY_ARN,
      "COGNITO_KMS_KEY_ARN"
    ),
    allowedDestinations: parseAllowedDestinations(
      env.AWS_NOTIFY_ALLOWED_DESTINATIONS
    ),
    timeToLive: parseTimeToLive(env.AWS_NOTIFY_TTL_SECONDS),
  };
}

export function buildNotifyRequest({
  notifyConfigurationId,
  notifyTemplateId,
  destinationPhoneNumber,
  code,
  timeToLive,
  triggerSource,
}) {
  const request = {
    NotifyConfigurationId: notifyConfigurationId,
    DestinationPhoneNumber: destinationPhoneNumber,
    TemplateVariables: { code },
    TimeToLive: timeToLive,
    Context: { cognitoTrigger: triggerSource },
  };

  if (notifyTemplateId) {
    request.TemplateId = notifyTemplateId;
  }

  return request;
}

async function decryptCognitoCode({ encryptedCode, cognitoKmsKeyArn }) {
  const keyring = new KmsKeyringNode({
    keyIds: [cognitoKmsKeyArn],
  });

  const { plaintext } = await decrypt(
    keyring,
    Buffer.from(encryptedCode, "base64")
  );

  return Buffer.from(plaintext).toString("utf8");
}

async function sendWithAwsNotify(parameters) {
  const command = new SendNotifyTextMessageCommand(
    buildNotifyRequest(parameters)
  );

  return notifyClient.send(command);
}

function required(value, name) {
  const normalized = optional(value);

  if (!normalized) {
    throw new Error(`missing-${name}`);
  }

  return normalized;
}

function optional(value) {
  if (typeof value !== "string") {
    return undefined;
  }

  const normalized = value.trim();
  return normalized || undefined;
}

function parseTimeToLive(value) {
  const normalized = optional(value);

  if (normalized === undefined) {
    return DEFAULT_TTL_SECONDS;
  }

  if (!/^\d+$/.test(normalized)) {
    throw new Error("invalid-AWS_NOTIFY_TTL_SECONDS");
  }

  const seconds = Number(normalized);

  if (
    !Number.isSafeInteger(seconds) ||
    seconds < MIN_TTL_SECONDS ||
    seconds > MAX_TTL_SECONDS
  ) {
    throw new Error("invalid-AWS_NOTIFY_TTL_SECONDS");
  }

  return seconds;
}

function parseAllowedDestinations(value) {
  const normalized = required(
    value,
    "AWS_NOTIFY_ALLOWED_DESTINATIONS"
  );

  if (normalized === "*") {
    return { allowAll: true, numbers: new Set() };
  }

  const numbers = normalized
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (
    numbers.length === 0 ||
    numbers.some((number) => !MEXICO_E164_PATTERN.test(number))
  ) {
    throw new Error("invalid-AWS_NOTIFY_ALLOWED_DESTINATIONS");
  }

  return { allowAll: false, numbers: new Set(numbers) };
}

function isDestinationAllowed(phoneNumber, allowedDestinations) {
  return (
    allowedDestinations.allowAll ||
    allowedDestinations.numbers.has(phoneNumber)
  );
}

function safeErrorDiagnostics(error) {
  const diagnostics = {};
  const name = error instanceof Error ? error.name : "UnknownError";

  diagnostics.errorName = /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(name)
    ? name
    : "UnknownError";

  const statusCode = error?.$metadata?.httpStatusCode;
  if (Number.isInteger(statusCode) && statusCode >= 400 && statusCode <= 599) {
    diagnostics.statusCode = statusCode;
  }

  const requestId = error?.$metadata?.requestId;
  if (
    typeof requestId === "string" &&
    /^[A-Za-z0-9-]{1,128}$/.test(requestId)
  ) {
    diagnostics.requestId = requestId;
  }

  return diagnostics;
}

function safeTriggerSource(value) {
  return NUMERIC_CODE_TRIGGER_SOURCES.has(value) ? value : "UNKNOWN";
}
