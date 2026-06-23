const plugins = [
  ['module:react-native-dotenv', {
    moduleName: '@env',
    path: '.env',
    safe: false,
    allowUndefined: true,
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
