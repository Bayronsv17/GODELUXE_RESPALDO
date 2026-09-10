module.exports = {
  root: true,
  extends: '@react-native',
  ignorePatterns: [
    'android/**/build/**',
  ],
  overrides: [
    {
      files: ['backend/**/*.js', 'backend-lambdas/**/*.js'],
      env: { node: true, es2022: true },
    },
    {
      files: ['jest.setup.js', '__tests__/**/*.[jt]s?(x)', 'src/**/__tests__/**/*.[jt]s?(x)'],
      env: { jest: true, node: true },
    },
  ],
};
