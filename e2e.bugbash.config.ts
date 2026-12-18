// Bug-bash config for `e2e explore`: spreads the project config and overrides what a bash needs (web and phone targets, personas). Not a merge gate.
import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';
import base from './e2e.config.ts';

const shared: E2EConfig = base;
const def = shared.agents?.default ?? {};

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

export default {
  ...shared,
  targets: [
    { name: 'web', engine: web(), app: { url: process.env.APP_URL ?? 'http://localhost:5173', permissions: { 'clipboard-read': 'grant', 'clipboard-write': 'grant' } } },
    { name: 'phone', engine: web({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, userAgent: IPHONE_UA }), app: { url: process.env.APP_URL ?? 'http://localhost:5173', permissions: { 'clipboard-read': 'grant', 'clipboard-write': 'grant' } } },
  ],
  retries: 0,
  reporters: ['list'],
  agents: {
    default: def,
    skeptic: { ...def, system: 'Distrust every number, date, count, size, label and claim on screen; cross-check each against every other place it appears.' },
    fuzzer: { ...def, system: "At every input, run the goal's input matrix before anything else, judging each entry before the next. Never take the happy path." },
  },
} satisfies E2EConfig;
