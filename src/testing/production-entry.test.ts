import { expect, it } from 'vitest';
import { productionManagementUrl } from '../features/integrations/ProductionPanel';

it('uses one HTTPS origin and keeps the local console exclusive to loopback maintenance', () => {
  expect(productionManagementUrl('https:', 'prod.example')).toBe(
    '/manage/production/',
  );
  expect(productionManagementUrl('http:', 'prod.example')).toBeNull();
  expect(productionManagementUrl('http:', '127.0.0.1.example')).toBeNull();
  expect(productionManagementUrl('http:', '127.0.0.1')).toBe(
    'http://127.0.0.1:8091/',
  );
});

it('keeps local maintenance available on legacy servers without a console capability', () => {
  expect(productionManagementUrl('https:', 'prod.example', false)).toBe(
    'http://127.0.0.1:8091/',
  );
  expect(productionManagementUrl('https:', 'prod.example', true)).toBe(
    '/manage/production/',
  );
});
