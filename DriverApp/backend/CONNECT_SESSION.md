# Embedded Connect onboarding (backend)

`POST /driver/wallet/connect-session` is an authenticated, device-session-bound
endpoint for the Stripe Connect embedded Account Onboarding component.

The request body is wrapped in the normal driver command envelope:

```json
{
  "sessionId": "device-id",
  "sessionToken": "device-session-token",
  "command": { "idempotencyKey": "connect-session:<unique-request>" }
}
```

The service derives the driver from the Cognito subject, creates or reuses the
identity-bound Accounts v2 recipient, verifies its `metadata.driver_sub`, and
then creates a short-lived `/v1/account_sessions` resource with only
`account_onboarding` enabled. `disable_stripe_user_authentication` is never
enabled by this endpoint.

The response contains the ephemeral `clientSecret`, `accountId`, and ISO
`expiresAt` for the mobile Stripe Connect SDK. The secret is returned only to
the authenticated caller: it is not logged, written to DynamoDB, or included
in an idempotency replay record. A fresh AccountSession must be requested when
the SDK refreshes its client secret.

The endpoint requires the existing `StripeSecretArn` configuration and the
`secretsmanager:GetSecretValue` permission already attached to
`DriverApiFunction`. It does not replace the hosted Account Link endpoint;
both flows use the same identity-bound Account record.
