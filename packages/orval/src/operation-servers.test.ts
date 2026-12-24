import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { OpenApiDocument, OutputOptions } from '@orval/core';
import { expect, it } from 'vite-plus/test';

import { generateSpec } from './generate-spec';
import { normalizeOptions } from './utils';

const ok = { '200': { description: 'OK' } };

const spec: OpenApiDocument = {
  openapi: '3.0.3',
  info: { title: 'Servers', version: '1' },
  servers: [{ url: 'https://root.example.com' }],
  paths: {
    '/operation-level/{id}': {
      get: {
        operationId: 'getOperationLevel',
        servers: [{ url: 'https://operation.example.com' }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: ok,
      },
    },
    '/path-level': {
      servers: [{ url: 'https://path.example.com' }],
      get: { operationId: 'getPathLevel', responses: ok },
      post: {
        operationId: 'postPathLevel',
        servers: [{ url: 'https://operation.example.com' }],
        responses: ok,
      },
    },
  },
};

const generate = async (output: OutputOptions, file: string) => {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'orval-servers-'));
  try {
    const options = await normalizeOptions(
      {
        input: { target: spec },
        output: {
          target: './client.ts',
          baseUrl: { getBaseUrlFromSpecification: true },
          ...output,
          override: { header: false, ...output.override },
        },
      },
      workspace,
    );
    await generateSpec(workspace, options);
    return await readFile(path.join(workspace, file), 'utf8');
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
};

it.each([
  { client: 'fetch' as const, file: 'client.ts' },
  { client: 'mcp' as const, file: 'http-client.ts' },
])(
  'uses operation-level servers before path-level and root servers ($client)',
  async ({ client, file }) => {
    const code = await generate({ client }, file);

    expect(code).toContain('https://operation.example.com/operation-level/');
    expect(code).toContain('`https://path.example.com/path-level`');
    expect(code).toContain('`https://operation.example.com/path-level`');
    expect(code).not.toContain('https://root.example.com');
  },
);

it('invalidates with the servers of the target query', async () => {
  const code = await generate(
    {
      client: 'react-query',
      override: {
        query: {
          mutationInvalidates: [
            {
              onMutations: ['postPathLevel'],
              invalidates: ['getOperationLevel'],
            },
          ],
        },
      },
    },
    'client.ts',
  );

  expect(code).toContain(
    "startsWith('https://operation.example.com/operation-level/')",
  );
  expect(code).not.toContain('https://root.example.com');
});
