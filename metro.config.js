const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const fs = require('fs');
const path = require('path');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const modulesPath = path.join(__dirname, 'node_modules');
const resolvedModulesPath = fs.realpathSync(modulesPath);
const config = resolvedModulesPath === modulesPath
  ? {}
  : {
      watchFolders: [resolvedModulesPath],
      resolver: { nodeModulesPaths: [resolvedModulesPath] },
    };

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
