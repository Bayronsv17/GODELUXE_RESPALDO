import assert from "node:assert/strict";
import test from "node:test";

import {
  buildNotifyRequest,
  createHandler,
  getConfig,
} from "./index.mjs";

const CONFIG = {
  AWS_NOTIFY_CONFIGURATION_ID: "nc-go-deluxe",
  AWS_NOTIFY_TEMPLATE_ID: "notify-code-verification-spanish-001",
  COGNITO_KMS_KEY_ARN:
    "arn:aws:kms:us-east-1:123456789012:key/example-key-id",
  AWS_NOTIFY_ALLOWED_DESTINATIONS: "+526141234567,+526141234568",
};

const EVENT = {
  triggerSource: "CustomSMSSender_Authentication",
  request: {
    type: "customSMSSenderRequestV1",
    code: "ZW5jcnlwdGVkLWNvZGU=",
    userAttributes: {
      phone_number: "+526141234567",
    },
  },
};

test("decrypts a Cognito code and sends it through the injected Notify adapter", async () => {
  const calls = { decrypt: [], send: [] };
  const log = createLogger();
  const handler = createHandler({
    env: CONFIG,
    logger: log.logger,
    decryptCode: async (input) => {
      calls.decrypt.push(input);
      return "12345678";
    },
    sendNotifyTextMessage: async (input) => {
      calls.send.push(input);
      return { MessageId: "message-id" };
    },
  });

  const response = await handler(EVENT);

  assert.equal(response, undefined);
  assert.deepEqual(calls.decrypt, [
    {
      encryptedCode: EVENT.request.code,
      cognitoKmsKeyArn: CONFIG.COGNITO_KMS_KEY_ARN,
    },
  ]);
  assert.deepEqual(calls.send, [
    {
      notifyConfigurationId: CONFIG.AWS_NOTIFY_CONFIGURATION_ID,
      notifyTemplateId: CONFIG.AWS_NOTIFY_TEMPLATE_ID,
      destinationPhoneNumber: EVENT.request.userAttributes.phone_number,
      code: "12345678",
      timeToLive: 120,
      triggerSource: EVENT.triggerSource,
    },
  ]);
  assert.equal(log.info.length, 1);
  assert.equal(log.error.length, 0);
  assertLogsDoNotContainSecrets(log, [
    EVENT.request.userAttributes.phone_number,
    EVENT.request.code,
    "12345678",
  ]);
});

test("omits TemplateId so AWS Notify can use its default template", () => {
  const config = getConfig({
    AWS_NOTIFY_CONFIGURATION_ID: "nc-default-template",
    AWS_NOTIFY_TEMPLATE_ID: "  ",
    COGNITO_KMS_KEY_ARN: "kms-key-arn",
    AWS_NOTIFY_ALLOWED_DESTINATIONS: "+526141234567",
  });

  assert.equal(config.notifyTemplateId, undefined);
  assert.deepEqual(
    buildNotifyRequest({
      notifyConfigurationId: config.notifyConfigurationId,
      notifyTemplateId: config.notifyTemplateId,
      destinationPhoneNumber: "+526141234567",
      code: "87654321",
      timeToLive: 120,
      triggerSource: EVENT.triggerSource,
    }),
    {
      NotifyConfigurationId: "nc-default-template",
      DestinationPhoneNumber: "+526141234567",
      TemplateVariables: { code: "87654321" },
      TimeToLive: 120,
      Context: { cognitoTrigger: EVENT.triggerSource },
    }
  );
});

test("includes the explicit Notify template when configured", () => {
  assert.deepEqual(
    buildNotifyRequest({
      notifyConfigurationId: "nc-explicit-template",
      notifyTemplateId: "notify-code-verification-spanish-001",
      destinationPhoneNumber: "+526141234567",
      code: "123456",
      timeToLive: 900,
      triggerSource: "CustomSMSSender_SignUp",
    }),
    {
      NotifyConfigurationId: "nc-explicit-template",
      DestinationPhoneNumber: "+526141234567",
      TemplateVariables: { code: "123456" },
      TimeToLive: 900,
      Context: { cognitoTrigger: "CustomSMSSender_SignUp" },
      TemplateId: "notify-code-verification-spanish-001",
    }
  );
});

test("rejects an incomplete Cognito event before decrypting or sending", async () => {
  let dependencyCalled = false;
  const log = createLogger();
  const handler = createHandler({
    env: CONFIG,
    logger: log.logger,
    decryptCode: async () => {
      dependencyCalled = true;
    },
    sendNotifyTextMessage: async () => {
      dependencyCalled = true;
    },
  });

  await assert.rejects(
    handler({
      triggerSource: EVENT.triggerSource,
      request: { code: EVENT.request.code, userAttributes: {} },
    }),
    { message: "OTP_DELIVERY_FAILED" }
  );

  assert.equal(dependencyCalled, false);
  assert.equal(JSON.parse(log.error[0]).stage, "validation");
  assertLogsDoNotContainSecrets(log, [EVENT.request.code]);
});

test("requires the Notify configuration and Cognito KMS key", async () => {
  const log = createLogger();
  const handler = createHandler({
    env: {},
    logger: log.logger,
    decryptCode: async () => {
      throw new Error("must-not-run");
    },
    sendNotifyTextMessage: async () => {
      throw new Error("must-not-run");
    },
  });

  await assert.rejects(handler(EVENT), { message: "OTP_DELIVERY_FAILED" });

  assert.equal(JSON.parse(log.error[0]).stage, "configuration");
  assertLogsDoNotContainSecrets(log, [
    EVENT.request.userAttributes.phone_number,
    EVENT.request.code,
  ]);
});

test("requires an explicit QA allowlist or the production wildcard", () => {
  assert.throws(
    () =>
      getConfig({
        ...CONFIG,
        AWS_NOTIFY_ALLOWED_DESTINATIONS: " ",
      }),
    { message: "missing-AWS_NOTIFY_ALLOWED_DESTINATIONS" }
  );

  const unrestricted = getConfig({
    ...CONFIG,
    AWS_NOTIFY_ALLOWED_DESTINATIONS: "*",
  });
  assert.equal(unrestricted.allowedDestinations.allowAll, true);
});

test("does not leak secrets from a provider failure", async () => {
  const code = "24681357";
  const log = createLogger();
  const handler = createHandler({
    env: CONFIG,
    logger: log.logger,
    decryptCode: async () => code,
    sendNotifyTextMessage: async ({ destinationPhoneNumber }) => {
      const error = new Error(
        `provider rejected ${destinationPhoneNumber} code ${code}`
      );
      error.name = "ThrottlingException";
      error.$metadata = {
        httpStatusCode: 429,
        requestId: "safe-request-id",
      };
      throw error;
    },
  });

  await assert.rejects(handler(EVENT), { message: "OTP_DELIVERY_FAILED" });

  const errorLog = JSON.parse(log.error[0]);
  assert.equal(errorLog.stage, "delivery");
  assert.equal(errorLog.errorName, "ThrottlingException");
  assert.equal(errorLog.statusCode, 429);
  assert.equal(errorLog.requestId, "safe-request-id");
  assertLogsDoNotContainSecrets(log, [
    EVENT.request.userAttributes.phone_number,
    EVENT.request.code,
    code,
  ]);
});

test("rejects unknown and AdminCreateUser trigger sources", async (t) => {
  for (const triggerSource of [
    `untrusted-${EVENT.request.userAttributes.phone_number}`,
    "CustomSMSSender_AdminCreateUser",
  ]) {
    await t.test(triggerSource, async () => {
      let dependencyCalled = false;
      const log = createLogger();
      const handler = createHandler({
        env: CONFIG,
        logger: log.logger,
        decryptCode: async () => {
          dependencyCalled = true;
          return "12345678";
        },
        sendNotifyTextMessage: async () => {
          dependencyCalled = true;
        },
      });

      await assert.rejects(handler({ ...EVENT, triggerSource }), {
        message: "OTP_DELIVERY_FAILED",
      });

      assert.equal(dependencyCalled, false);
      assert.equal(JSON.parse(log.error[0]).triggerSource, "UNKNOWN");
      assertLogsDoNotContainSecrets(log, [
        EVENT.request.userAttributes.phone_number,
      ]);
    });
  }
});

test("rejects destinations outside the expected Mexican E.164 format", async () => {
  let dependencyCalled = false;
  const log = createLogger();
  const handler = createHandler({
    env: CONFIG,
    logger: log.logger,
    decryptCode: async () => {
      dependencyCalled = true;
      return "12345678";
    },
    sendNotifyTextMessage: async () => {
      dependencyCalled = true;
    },
  });

  await assert.rejects(
    handler({
      ...EVENT,
      request: {
        ...EVENT.request,
        userAttributes: { phone_number: "+12065550100" },
      },
    }),
    { message: "OTP_DELIVERY_FAILED" }
  );

  assert.equal(dependencyCalled, false);
  assert.equal(JSON.parse(log.error[0]).stage, "validation");
  assertLogsDoNotContainSecrets(log, ["+12065550100"]);
});

test("rejects a valid Mexican destination that is outside the QA allowlist", async () => {
  let dependencyCalled = false;
  const log = createLogger();
  const unlistedPhoneNumber = "+526141234569";
  const handler = createHandler({
    env: CONFIG,
    logger: log.logger,
    decryptCode: async () => {
      dependencyCalled = true;
      return "12345678";
    },
    sendNotifyTextMessage: async () => {
      dependencyCalled = true;
    },
  });

  await assert.rejects(
    handler({
      ...EVENT,
      request: {
        ...EVENT.request,
        userAttributes: { phone_number: unlistedPhoneNumber },
      },
    }),
    { message: "OTP_DELIVERY_FAILED" }
  );

  assert.equal(dependencyCalled, false);
  assert.equal(JSON.parse(log.error[0]).stage, "validation");
  assertLogsDoNotContainSecrets(log, [unlistedPhoneNumber]);
});

test("preserves leading zeroes in six-digit Cognito codes", async () => {
  const calls = [];
  const handler = createHandler({
    env: CONFIG,
    logger: createLogger().logger,
    decryptCode: async () => "012345",
    sendNotifyTextMessage: async (input) => calls.push(input),
  });

  await handler({ ...EVENT, triggerSource: "CustomSMSSender_SignUp" });
  assert.equal(calls[0].code, "012345");
});

test("rejects decrypted values that are not 6 to 8 digits", async (t) => {
  for (const invalidCode of ["12345", "123456789", "ABC12345"]) {
    await t.test(invalidCode, async () => {
      let sendCalled = false;
      const log = createLogger();
      const handler = createHandler({
        env: CONFIG,
        logger: log.logger,
        decryptCode: async () => invalidCode,
        sendNotifyTextMessage: async () => {
          sendCalled = true;
        },
      });

      await assert.rejects(handler(EVENT), {
        message: "OTP_DELIVERY_FAILED",
      });

      assert.equal(sendCalled, false);
      assert.equal(JSON.parse(log.error[0]).stage, "decryption");
      assertLogsDoNotContainSecrets(log, [invalidCode]);
    });
  }
});

test("uses a default TTL of 120 seconds and accepts a valid override", () => {
  assert.equal(getConfig(CONFIG).timeToLive, 120);
  assert.equal(
    getConfig({ ...CONFIG, AWS_NOTIFY_TTL_SECONDS: "120" }).timeToLive,
    120
  );
});

test("rejects Notify TTL values outside the AWS range", () => {
  for (const invalidTtl of ["4", "259201", "10.5", "not-a-number"]) {
    assert.throws(
      () => getConfig({ ...CONFIG, AWS_NOTIFY_TTL_SECONDS: invalidTtl }),
      { message: "invalid-AWS_NOTIFY_TTL_SECONDS" }
    );
  }
});

function createLogger() {
  const info = [];
  const error = [];

  return {
    info,
    error,
    logger: {
      info: (entry) => info.push(entry),
      error: (entry) => error.push(entry),
    },
  };
}

function assertLogsDoNotContainSecrets(log, secrets) {
  const output = [...log.info, ...log.error].join("\n");

  for (const secret of secrets) {
    assert.equal(
      output.includes(secret),
      false,
      `logs unexpectedly contained sensitive value: ${secret}`
    );
  }
}
