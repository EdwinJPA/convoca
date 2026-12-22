const js = require('@eslint/js');
const globals = require('globals');

const MAINTAINABILITY_RULES = {
  complexity: ['error', 20],
  'max-depth': ['error', 3],
  'max-params': ['error', 5],
  'max-lines-per-function': ['error', { max: 100, skipBlankLines: true }],
};

module.exports = [
  { ignores: ['node_modules/', 'coverage/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'commonjs',
      globals: globals.node,
    },
    rules: {
      ...MAINTAINABILITY_RULES,
      'default-case-last': 'error',
      eqeqeq: 'error',
      'no-duplicate-imports': 'error',
      'no-else-return': 'error',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-lonely-if': 'error',
      'no-nested-ternary': 'error',
      'no-param-reassign': 'error',
      'no-promise-executor-return': 'error',
      'no-shadow': 'error',
      'no-throw-literal': 'error',
      'no-unneeded-ternary': 'error',
      'no-unused-expressions': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
      'no-use-before-define': ['error', { functions: false, variables: false }],
      'no-useless-return': 'error',
      'no-var': 'error',
      'object-shorthand': 'error',
      'prefer-arrow-callback': 'error',
      'prefer-const': 'error',
      'prefer-template': 'error',
      radix: 'error',
    },
  },
  {
    files: ['src/**/*.js'],
    rules: {
      'no-restricted-globals': ['error', 'isFinite', 'isNaN', 'parseFloat', 'parseInt'],
    },
  },
  {
    files: ['src/features/*/domain/**/*.js'],
    rules: {
      'no-restricted-modules': ['error', 'discord.js', 'express', 'mongoose'],
    },
  },
  {
    files: ['tests/**/*.js'],
    rules: {
      complexity: 'off',
      'max-depth': 'off',
      'max-lines-per-function': 'off',
      'no-nested-ternary': 'off',
      'no-promise-executor-return': 'off',
      'no-shadow': 'off',
    },
  },
];
