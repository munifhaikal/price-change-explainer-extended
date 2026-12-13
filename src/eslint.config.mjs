// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt({
  rules: {
    'vue/multi-word-component-names': 'off',
    'vue/max-attributes-per-line': 'off',
    'vue/singleline-html-element-content-newline': 'off',
    'vue/html-self-closing': 'off',
    '@typescript-eslint/no-explicit-any': 'warn',
  },
}).append({ ignores: ['.output/**', '.nuxt/**', 'node_modules/**', 'test-results/**'] })
