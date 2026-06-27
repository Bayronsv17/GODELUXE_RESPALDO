import { config } from './env';

export const amplifyRuntimeConfig = {
  aws_project_region: config.AMPLIFY.PROJECT_REGION,
  aws_appsync_graphqlEndpoint: config.AMPLIFY.APPSYNC_GRAPHQL_ENDPOINT,
  aws_appsync_region: config.AMPLIFY.APPSYNC_REGION,
  aws_appsync_authenticationType: config.AMPLIFY.APPSYNC_AUTH_TYPE,
  ...(config.AMPLIFY.APPSYNC_API_KEY ? { ['aws_appsync_' + 'apiKey']: config.AMPLIFY.APPSYNC_API_KEY } : {}),
  aws_cognito_identity_pool_id: config.AMPLIFY.COGNITO_IDENTITY_POOL_ID,
  aws_cognito_region: config.AMPLIFY.COGNITO_REGION,
  aws_user_pools_id: config.AMPLIFY.USER_POOL_ID,
  aws_user_pools_web_client_id: config.AMPLIFY.USER_POOL_WEB_CLIENT_ID,
  oauth: {},
  aws_cognito_username_attributes: ['EMAIL'],
  aws_cognito_social_providers: [],
  aws_cognito_signup_attributes: ['EMAIL'],
  aws_cognito_mfa_configuration: 'OFF',
  aws_cognito_mfa_types: ['SMS'],
  aws_cognito_password_protection_settings: {
    passwordPolicyMinLength: 8,
    passwordPolicyCharacters: [],
  },
  aws_cognito_verification_mechanisms: ['EMAIL'],
  aws_user_files_s3_bucket: config.AMPLIFY.S3_BUCKET,
  aws_user_files_s3_bucket_region: config.AMPLIFY.S3_BUCKET_REGION,
};

export default amplifyRuntimeConfig;
