const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const { withNativeWind } = require('nativewind/metro');

/**
 * Metro configuration — NativeWind (Tailwind) + TARIS eager-bundle guard.
 * @type {import('@react-native/metro-config').MetroConfig}
 */
let config = mergeConfig(getDefaultConfig(__dirname), {
  server: {
    enhanceMiddleware: (middleware) => (req, res, next) => {
      // TARIS: the dev client requests lazy bundles; inline requires inside
      // JSX (`component={SplashScreen}`) then resolve against modules that
      // are not in the eager graph and return undefined. Force eager bundles.
      if (req.url && req.url.includes('lazy=true')) {
        req.url = req.url.replace('lazy=true', 'lazy=false');
      }
      return middleware(req, res, next);
    },
  },
});

config = withNativeWind(config, { input: './src/global.css' });

module.exports = config;
