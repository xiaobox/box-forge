import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      // recommended 里是 warn；批量抑制基线（eslint-suppressions.json）只覆盖 error，
      // 提成 error 才能让「存量入基线、新增即失败」对这条也生效。
      'react-hooks/exhaustive-deps': 'error',
      // TanStack Query key 必须在 src/lib/queryKeys.ts 登记（含「是否嵌项目归属」声明），
      // 登记表之外禁止写字面量 `queryKey: ["…", …]`——否则项目改动后的失效集会漏。
      // 存量 43 处已进抑制基线（只减不增）。
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'Property[key.name="queryKey"] > ArrayExpression > Literal:first-child[value=/^[a-z]/]',
          message:
            'queryKey 字面量请在 src/lib/queryKeys.ts 登记后引用（要声明是否嵌项目归属）。',
        },
      ],
    },
  },
  {
    files: ['src/lib/queryKeys.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    // 测试文件里 `as any` / mock 参数用 any 是常态，不当作产品代码债务。
    files: ['**/__tests__/**/*.{ts,tsx}', '**/*.test.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      // 测试里断言失效 / 预热缓存时直接写字面量 key 是合理的。
      'no-restricted-syntax': 'off',
    },
  },
  {
    // 路由表天然是「组件 + loader/lazy 工厂」混合导出，不是 Fast Refresh 问题。
    files: ['src/router.tsx'],
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
])
