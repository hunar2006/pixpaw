const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/', 'dist/', 'pets/', '.venv/'] },
  js.configs.recommended,
  {
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
    rules: { 'no-unused-vars': ['error', { ignoreRestSiblings: true }] },
  },
  // renderer pages: plain browser scripts that reach main through the object their preload exposes
  { files: ['src/pet.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser, api: 'readonly' } } },
  { files: ['src/newpet.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser, newpet: 'readonly' } } },
  { files: ['src/setup.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser, setup: 'readonly' } } },
  {
    files: ['src/talk.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, talk: 'readonly', TalkView: 'readonly' } },
  },
  {
    files: ['src/toy.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, toy: 'readonly', TalkView: 'readonly' } },
  },
  { files: ['src/home.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser, home: 'readonly' } } },
  { files: ['src/sticky.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser, sticky: 'readonly' } } },
  // shared by the talk panel (a browser script) and the tests (CommonJS)
  { files: ['src/talk-view.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser, module: 'writable' } } },
];
