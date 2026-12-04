module.exports = {
  presets: [
    ['module:@react-native/babel-preset', {
      // TARIS: disable inline requires — with lazy dev bundles the
      // transform turned JSX `component={Screen}` props into synchronous
      // requires of lazily-bundled modules, which resolve to undefined.
      inlineRequires: false,
    }],
    'nativewind/babel',
  ],
  plugins: [
    // Reanimated 4 requires the worklets babel plugin (must be listed first).
    'react-native-worklets/plugin',
  ],
};
