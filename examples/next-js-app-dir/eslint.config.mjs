// SidekickDB: Next 16 removed `next lint`; the starter lints with ESLint's
// flat config, as examples/vercel-ai-sdk does.
import nextTypescript from 'eslint-config-next/typescript';
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';

const eslintConfig = [
  ...nextTypescript,
  ...nextCoreWebVitals,
  {
    ignores: [
      'node_modules/**',
      '.next/**',
      'out/**',
      'build/**',
      'next-env.d.ts',
    ],
  },
  {
    // `interface AppSchema extends _AppSchema {}` in src/sidekick.schema.ts
    // gives nicer editor hints than the type alias.
    rules: {
      '@typescript-eslint/no-empty-object-type': [
        'error',
        { allowInterfaces: 'with-single-extends' },
      ],
    },
  },
];

export default eslintConfig;
