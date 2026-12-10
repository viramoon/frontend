import path from 'node:path';
import { fileURLToPath } from 'node:url';

const sourceRoot = fileURLToPath(new URL('../src/', import.meta.url));

function sourceParts(filename) {
  const relative = path.relative(sourceRoot, filename);
  if (
    path.isAbsolute(relative) ||
    relative === '..' ||
    relative.startsWith('..' + path.sep)
  )
    return;
  return (relative || '.').split(path.sep);
}

function resolveImport(filename, name) {
  if (name.startsWith('@/') || name.startsWith('/src/')) {
    const prefix = name.startsWith('@/') ? 2 : 5;
    return path.resolve(sourceRoot, name.slice(prefix));
  }
  if (name.startsWith('.')) return path.resolve(path.dirname(filename), name);
  if (path.isAbsolute(name)) return name;
}

function literalImport(source) {
  if (source?.type === 'TemplateLiteral' && source.expressions.length === 0)
    return source.quasis[0].value.cooked;
  return source?.value;
}

const forbiddenLayers = new Map([
  ['api', new Set(['components', 'features', 'app'])],
  ['components', new Set(['api', 'features'])],
]);

export const moduleBoundaries = {
  meta: {
    type: 'problem',
    messages: {
      crossFeature: 'Features {{from}} and {{to}} must be composed in src/app.',
      crossLayer: 'src/{{from}} cannot import src/{{to}}.',
      externalSource:
        'The domain layer cannot import local modules outside src/domain.',
      react: 'The domain layer cannot depend on React.',
    },
    schema: [],
  },
  create(context) {
    const filename = context.filename;
    const [from, feature] = sourceParts(filename) ?? [];
    if (!from) return {};

    function check(source) {
      const name = literalImport(source);
      if (typeof name !== 'string') return;
      if (
        from === 'domain' &&
        /^(?:react(?:-[-\w]+)?|@tanstack\/react-[-\w]+)(?:\/|$)/.test(name)
      ) {
        context.report({ node: source, messageId: 'react' });
        return;
      }

      const target = resolveImport(filename, name);
      if (!target) return;
      const [to, otherFeature] = sourceParts(target) ?? [];
      if (!to) {
        if (from === 'domain')
          context.report({ node: source, messageId: 'externalSource' });
        return;
      }

      if (
        from === 'features' &&
        to === 'features' &&
        otherFeature !== feature
      ) {
        context.report({
          node: source,
          messageId: 'crossFeature',
          data: { from: feature, to: otherFeature },
        });
      } else if (
        (from === 'domain' && to !== 'domain') ||
        forbiddenLayers.get(from)?.has(to)
      ) {
        context.report({
          node: source,
          messageId: 'crossLayer',
          data: { from, to },
        });
      }
    }

    function checkJsx(node) {
      if (from === 'domain') context.report({ node, messageId: 'react' });
    }

    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSImportType: (node) => check(node.argument.literal),
      TSExternalModuleReference: (node) => check(node.expression),
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'require')
          check(node.arguments[0]);
      },
      JSXElement: checkJsx,
      JSXFragment: checkJsx,
    };
  },
};
