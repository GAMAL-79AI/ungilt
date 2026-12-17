#!/usr/bin/env node
// Ungilt as an MCP server (stdio), for Claude Code, Cursor and Claude Desktop.
// Ask: "ungilt my app at https://..." and the tool checks it and returns the grade, the top fixes and the card.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { ungilt, VERSION } from '../src/index.mjs';

const server = new McpServer({ name: 'ungilt', version: VERSION });

server.registerTool(
  'ungilt',
  {
    title: 'Ungilt: is this app really finished?',
    description:
      'Check a public web app (built with Lovable, Bolt, Replit, v0, Cursor or anything else) in a real headless browser at phone and computer size. ' +
      'It taps every button and link on the same site and checks eight things: paywall leaks, leaked code text, dead controls, console errors, phone fit, installable, exposed secrets and basics. ' +
      'Returns a grade (24k, 22k, 18k, 14k, 9k or gilt), the score per check, the top three fixes in plain English, and a shareable PNG card. ' +
      'Read-only: it follows robots.txt, never submits forms and blocks every POST, PUT, PATCH and DELETE. Use when someone asks to "ungilt" an app or check whether it is finished.',
    inputSchema: {
      url: z.string().describe('The public address of the app, for example https://my-app.lovable.app'),
      name: z.string().optional().describe("The app's name for the card. Defaults to the site's address."),
      maxPages: z.number().int().min(1).max(50).optional().describe('Pages to open (default 12).'),
      outDir: z.string().optional().describe('Folder for report.md, report.json, card.png and shots/. Defaults to a new folder in the system temp folder.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async ({ url, name, maxPages, outDir }) => {
    const target = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const host = (() => {
      try {
        return new URL(target).host.replace(/[^\w.-]/g, '_');
      } catch {
        return 'site';
      }
    })();
    const out = outDir || fs.mkdtempSync(path.join(os.tmpdir(), `ungilt-${host}-`));
    try {
      const { report, files } = await ungilt(target, { out, name, maxPages });
      const ng = report.notGraded;
      const lines = ng
        ? [
            `Not graded: ${ng.title.toLowerCase()}.`,
            ng.detail,
            ...(ng.failed.length ? ['', 'Requests that failed or were stopped:', ...ng.failed.map((f) => `- ${f}`)] : []),
            '',
            `Screenshot: ${path.join(path.dirname(files.json), ng.shot || '')}`,
            `Full report: ${files.markdown}`,
            '',
            'Checked with Ungilt · by 79 Elements (https://79elements.com)',
          ]
        : [
        `Grade: ${report.grade} (score ${report.score} of 100, ${report.karats} karats)${report.cappedBy ? `, capped at gilt by ${report.cappedBy}` : ''}`,
        '',
        ...report.checks.map((c) => `- ${c.label}: ${c.score}${c.findings ? ` (${c.findings} finding${c.findings === 1 ? '' : 's'})` : ''}`),
        '',
        report.topFixes.length ? 'Fix first:' : 'Nothing to fix. Every check passed.',
        ...report.topFixes.map((f, i) => `${i + 1}. ${f.title}. ${f.fix}`),
        '',
        `Checked ${report.stats.pages} page(s) with ${report.stats.clicks} taps in ${report.seconds} s.`,
        ...(report.coverage?.warning ? [`Only part of the app was checked: ${report.coverage.warning}`] : []),
        `Full report: ${files.markdown}`,
        `JSON: ${files.json}`,
        `Card: ${files.card}`,
        '',
        'Checked with Ungilt · by 79 Elements (https://79elements.com)',
      ];
      return {
        content: [
          { type: 'text', text: lines.join('\n') },
          { type: 'image', data: fs.readFileSync(files.card).toString('base64'), mimeType: 'image/png' },
        ],
      };
    } catch (e) {
      return { isError: true, content: [{ type: 'text', text: `Ungilt could not check ${target}: ${e.message}` }] };
    }
  },
);

await server.connect(new StdioServerTransport());
