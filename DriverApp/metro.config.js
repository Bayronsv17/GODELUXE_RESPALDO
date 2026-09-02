const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const defaultConfig = getDefaultConfig(__dirname);

const config = {
	watchFolders: [path.resolve(__dirname)],
	transformer: {
		...defaultConfig.transformer,
		getTransformOptions: async () => ({
			transform: {
				experimentalImportSupport: false,
				inlineRequires: true,
			},
		}),
	},
	resolver: {
		...defaultConfig.resolver,
		blockList: [
			/.*[/\\]backend-lambdas[/\\]node_modules[/\\].*/,
			/.*[/\\]android[/\\](app[/\\]build|build|\.gradle)[/\\].*/,
			/.*[/\\]ios[/\\](build|Pods)[/\\].*/,
		],
	},
};

module.exports = mergeConfig(defaultConfig, config);
