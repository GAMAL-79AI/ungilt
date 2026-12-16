import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { serveFixture } from '../fixtures/serve.mjs';

test('MCP server: lists the ungilt tool and grades a site', { timeout: 180000 }, async () => {
  const site = await serveFixture('golden');
  const client = new Client({ name: 'ungilt-test', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.resolve('bin/ungilt-mcp.mjs')] }));
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name), ['ungilt']);
    const res = await client.callTool({ name: 'ungilt', arguments: { url: site.url, name: 'Slow Bread', outDir: path.resolve('test-output/mcp') } });
    assert.ok(!res.isError, res.content?.[0]?.text);
    assert.match(res.content[0].text, /^Grade: 24k/);
    assert.match(res.content[0].text, /Checked [4-9] page\(s\) with \d+ taps/);
    assert.equal(res.content[1].type, 'image');
    assert.equal(res.content[1].mimeType, 'image/png');
  } finally {
    await client.close();
    await site.close();
  }
});
