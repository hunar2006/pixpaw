const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/', 'dist/', 'pets/'] },
  js.configs.recommended,
  {
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
    rules: { 'no-unused-vars': ['error', { ignoreRestSiblings: true }] },
  },
  // renderer pages: plain browser scripts that reach main through the object their preload exposes
  { files: ['src/pet.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser, api: 'readonly' } } },
  { files: ['src/newpet.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser, newpet: 'readonly' } } },
  { files: ['src/setup.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser, setup: 'readonly' } } },
];
