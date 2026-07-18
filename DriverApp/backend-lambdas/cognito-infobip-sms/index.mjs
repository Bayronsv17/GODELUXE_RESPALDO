import { SSMClient, GetParameterCommand } from "@aws-sdk/client-ssm";
import {
  buildClient,
  CommitmentPolicy,
  KmsKeyringNode,
} from "@aws-crypto/client-node";

const ssm = new SSMClient({});

const { decrypt } = buildClient(
  CommitmentPolicy.REQUIRE_ENCRYPT_ALLOW_DECRYPT
);

let infobipApiKeyPromise;

export const handler = async (event) => {
  const triggerSource = event?.triggerSource || "UNKNOWN";

  try {
    const config = getConfig();
    const phoneNumber = event?.request?.userAttributes?.phone_number;
    const encryptedCode = event?.request?.code;

    if (!phoneNumber || !encryptedCode) {
      throw new Error("missing-cognito-otp-data");
    }

    // La prueba de Infobip sólo permite el número verificado.
    if (phoneNumber !== config.trialAllowedDestination) {
      throw new Error("trial-destination-not-allowed");
    }

    const keyring = new KmsKeyringNode({
      keyIds: [config.cognitoKmsKeyArn],
    });

    const { plaintext } = await decrypt(
      keyring,
      Buffer.from(encryptedCode, "base64")
    );

    const code = plaintext.toString("utf8").trim();

    if (!code) {
      throw new Error("empty-otp-code");
    }

    const infobipApiKey = await getInfobipApiKey(config.apiKeyParameter);

    const response = await fetch(
      `https://${config.infobipBaseUrl}/sms/3/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `App ${infobipApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messages: [
            {
              sender: config.infobipSender,
              destinations: [{ to: phoneNumber }],
              content: {
                text: `GoDeluxe: tu código de acceso es ${code}. No lo compartas.`,
              },
            },
          ],
        }),
      }
    );

    if (!response.ok) {
      console.error(
        JSON.stringify({
          service: "cognito-infobip-sms",
          outcome: "infobip-rejected",
          triggerSource,
          statusCode: response.status,
        })
      );
      throw new Error("infobip-rejected-request");
    }

    console.info(
      JSON.stringify({
        service: "cognito-infobip-sms",
        outcome: "sent",
        triggerSource,
      })
    );

    return { ok: true };
  } catch (error) {
    console.error(
      JSON.stringify({
        service: "cognito-infobip-sms",
        outcome: "failed",
        triggerSource,
        reason: error instanceof Error ? error.message : "unknown-error",
      })
    );

    throw new Error("OTP_DELIVERY_FAILED");
  }
};

function getConfig() {
  return {
    apiKeyParameter: required(
      process.env.INFOBIP_API_KEY_PARAMETER,
      "INFOBIP_API_KEY_PARAMETER"
    ),
    infobipBaseUrl: required(
      process.env.INFOBIP_BASE_URL,
      "INFOBIP_BASE_URL"
    )
      .replace(/^https?:\/\//, "")
      .replace(/\/+$/, ""),
    infobipSender: required(
      process.env.INFOBIP_SENDER,
      "INFOBIP_SENDER"
    ),
    cognitoKmsKeyArn: required(
      process.env.COGNITO_KMS_KEY_ARN,
      "COGNITO_KMS_KEY_ARN"
    ),
    trialAllowedDestination: required(
      process.env.TRIAL_ALLOWED_DESTINATION,
      "TRIAL_ALLOWED_DESTINATION"
    ),
  };
}

async function getInfobipApiKey(parameterName) {
  if (!infobipApiKeyPromise) {
    infobipApiKeyPromise = ssm
      .send(
        new GetParameterCommand({
          Name: parameterName,
          WithDecryption: true,
        })
      )
      .then((response) => {
        const value = response.Parameter?.Value;

        if (!value) {
          throw new Error("empty-infobip-api-key");
        }

        return value;
      });
  }

  try {
    return await infobipApiKeyPromise;
  } catch (error) {
    infobipApiKeyPromise = undefined;
    throw error;
  }
}

function required(value, name) {
  if (!value) {
    throw new Error(`missing-${name}`);
  }

  return value;
}