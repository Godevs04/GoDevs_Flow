/** pnpm keeps packages under node_modules/.pnpm, so the "transform these" list has to allow that folder. */
const { transform } = require('jest-expo/jest-preset');

module.exports = {
  preset: 'jest-expo',
  // The icon package ships .mjs files, which the preset's own pattern leaves out.
  transform: { '\\.mjs$': transform['\\.[jt]sx?$'] },
  setupFiles: ['<rootDir>/test/setup.ts'],
  testMatch: ['<rootDir>/test/**/*.test.{ts,tsx}'],
  moduleNameMapper: { '^@/assets/(.*)$': '<rootDir>/assets/$1', '^@/(.*)$': '<rootDir>/src/$1' },
  transformIgnorePatterns: ['node_modules/(?!(.pnpm|(jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|lucide-react-native|react-native-svg|standard-navigation|@godevsflow))'],
};
