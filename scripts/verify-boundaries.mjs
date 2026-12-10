import assert from 'node:assert/strict';
import { ESLint } from 'eslint';

const eslint = new ESLint();
for (const [filePath, code, forbidden] of [
  ['src/features/trading/example.ts', "import '../blog/post';", true],
  [
    'src/features/trading/example.ts',
    "export * from '@/features/blog/post';",
    true,
  ],
  ['src/features/trading/example.ts', "void import('../blog/post');", true],
  ['src/features/trading/example.ts', "import './order';", false],
  ['src/features/trading/example.ts', "import '@/domain/market/chart';", false],
  ['src/app/routes/example.ts', "import '@/features/blog/post';", false],
  [
    'src/api/example.ts',
    "import type { X } from '@/features/market/terminal';",
    true,
  ],
  ['src/api/example.ts', "export type { X } from '../components/chart';", true],
  ['src/api/example.ts', "void import('../app/routes/registry');", true],
  ['src/api/generated/example.ts', "import '@/features/market/view';", true],
  ['src/api/example.ts', "import './generated/client';", false],
  [
    'src/api/example.ts',
    "import type { X } from '@/domain/market/chart';",
    false,
  ],
  ['src/components/example.ts', "import '../api/operations';", true],
  [
    'src/components/example.ts',
    "export * from '@/features/market/view';",
    true,
  ],
  ['src/components/example.ts', "import '@/domain/operations';", false],
  [
    'src/domain/research/example.ts',
    "type X = import('@/api/generated/sdk').X;",
    true,
  ],
  [
    'src/domain/research/example.ts',
    "export * from '../../components/chart';",
    true,
  ],
  [
    'src/domain/research/example.ts',
    'void import(`@/features/research/fixture`);',
    true,
  ],
  ['src/domain/research/example.ts', "import '@/app/routes/registry';", true],
  ['src/domain/research/example.ts', "import '../../hooks/session';", true],
  ['src/domain/research/example.ts', "import '../../../vite.config';", true],
  [
    'src/domain/research/example.ts',
    "const x = require('@/features/market/view');",
    true,
  ],
  [
    'src/domain/research/example.ts',
    "import x = require('@/api/client');",
    true,
  ],
  [
    'src/domain/research/example.ts',
    "import type { ReactNode } from 'react';",
    true,
  ],
  ['src/domain/research/example.ts', "import 'react/jsx-runtime';", true],
  ['src/domain/research/example.ts', "import '@tanstack/react-query';", true],
  ['src/domain/research/example.tsx', 'export const x = <p />;', true],
  [
    'src/domain/research/example.ts',
    "import type { X } from './adapter';",
    false,
  ],
]) {
  const [result] = await eslint.lintText(code, { filePath });
  assert.equal(result.fatalErrorCount, 0, filePath + ': ' + code);
  const boundaryErrors = result.messages.filter(
    (message) => message.ruleId === 'architecture/module-boundaries',
  );
  assert.equal(
    boundaryErrors.length,
    Number(forbidden),
    filePath + ': ' + code,
  );
}
console.log(
  'Module boundaries verified for API, components, domain and features',
);
