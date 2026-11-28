import { defineConfig } from '@hey-api/openapi-ts';

export default defineConfig({
  input: process.env.WEB_OPENAPI_INPUT,
  output: process.env.WEB_CLIENT_OUTPUT,
  plugins: [
    '@hey-api/typescript',
    '@hey-api/sdk',
    '@hey-api/client-fetch',
    {
      name: '@tanstack/react-query',
      $hooks: {
        operations: {
          isQuery: ({ path }) => {
            // W16 connections use stream transports and have no query result.
            if (
              path === '/api/v1/options/flow/sse' ||
              path === '/api/v1/options/flow/ws'
            )
              return false;
          },
        },
      },
    },
  ],
});
