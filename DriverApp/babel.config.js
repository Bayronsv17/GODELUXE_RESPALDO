const plugins = [
  ['module:react-native-dotenv', {
    moduleName: '@env',
    path: '.env',
    safe: false,
    allowUndefined: true,
    allowlist: [
      'GOOGLE_MAPS_API_KEY',
      'DRIVER_API_URL',
      'REST_GEO_BASE_URL',
      'DEMAND_ZONES_URL',
      'STRIPE_PUBLISHABLE_KEY',
      'CHAT_CRYPTO_SALT',
      'AMPLIFY_PROJECT_REGION',
      'AMPLIFY_AUTH_USER_POOL_ID',
      'AMPLIFY_AUTH_USER_POOL_CLIENT_ID',
      'AMPLIFY_AUTH_IDENTITY_POOL_ID',
      'AMPLIFY_DATA_URL',
      'AWS_S3_BUCKET',
      'AWS_S3_BUCKET_REGION',
    ],
    blocklist: ['AMPLIFY_APPSYNC_API_KEY', 'AMPLIFY_DATA_API_KEY'],
  }],
  'react-native-reanimated/plugin',
];

if (process.env.NODE_ENV === 'production') {
  plugins.push('transform-remove-console');
}

module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins,
};
