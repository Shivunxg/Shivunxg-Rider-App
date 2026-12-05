#!/usr/bin/env node
/**
 * Self-contained pre-deploy check for Shivunxg-Rider-App.
 * Runs on Vercel before every build (via "prebuild" in package.json).
 * No cross-repo dependency — checks only what this repo owns.
 *
 * Checks:
 *  1. VALID_TRANSITIONS keys and targets all exist in DeliveryStatus enum
 *  2. Timestamp patches in action handler use correct status names
 */

import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT   = join(dirname(fileURLToPath(import.meta.url)), '..');
const OK     = '\x1b[32m✅ OK\x1b[0m';
const FAIL   = '\x1b[31m❌ FAIL\x1b[0m';
const HEAD   = s => `\x1b[1m\x1b[36m${s}\x1b[0m`;
const WARN   = s => `\x1b[33m   ⚠  ${s}\x1b[0m`;
const INFO   = s => `\x1b[90m   →  ${s}\x1b[0m`;

function read(rel) { return readFileSync(join(ROOT, rel), 'utf8'); }

let failures = 0;
function check(name, fn) {
  console.log(HEAD(`\n${name}`));
  const warnings = [];
  const pass = fn(warnings);
  if (pass) {
    console.log(`  ${OK}`);
  } else {
    console.log(`  ${FAIL}`);
    failures++;
  }
  warnings.forEach(w => console.log(WARN(w)));
}

// ── 1. Parse DeliveryStatus enum ─────────────────────────────────────────────
const typesSource = read('src/types.ts');
const enumBlock = typesSource.match(/enum DeliveryStatus\s*\{([^}]+)\}/)?.[1] ?? '';
const enumValues = new Set(
  [...enumBlock.matchAll(/=\s*'([^']+)'/g)].map(m => m[1])
);

check('CHECK 1: DeliveryStatus enum is non-empty', warns => {
  warns.push(INFO(`Values: ${[...enumValues].join(', ')}`).slice(3));
  if (enumValues.size === 0) { warns.push('Could not parse DeliveryStatus enum from src/types.ts'); return false; }
  return true;
});

// ── 2. VALID_TRANSITIONS names match enum ────────────────────────────────────
const actionSource = read('api/orders/[id]/[action].ts');
const transBlock   = actionSource.match(/VALID_TRANSITIONS[^=]*=\s*\{([^}]+)\}/)?.[1] ?? '';
const transKeys    = [...transBlock.matchAll(/^\s*([A-Z_]+)\s*:/gm)].map(m => m[1]);
const transTargets = [...transBlock.matchAll(/'([A-Z_]+)'/g)].map(m => m[1]);
const allTransNames = new Set([...transKeys, ...transTargets]);

check('CHECK 2: VALID_TRANSITIONS names exist in DeliveryStatus enum', warns => {
  const bad = [...allTransNames].filter(n => !enumValues.has(n));
  if (bad.length) {
    bad.forEach(n => warns.push(`'${n}' is in VALID_TRANSITIONS but NOT in DeliveryStatus enum`));
    return false;
  }
  warns.push(INFO(`Keys: ${transKeys.join(', ')}`).slice(3));
  return true;
});

// ── 3. Timestamp patch blocks use correct status names ───────────────────────
check('CHECK 3: Timestamp patch conditions use valid status names', warns => {
  const statusPatches = [...actionSource.matchAll(/status === '([A-Z_]+)'/g)].map(m => m[1]);
  const bad = statusPatches.filter(s => !enumValues.has(s));
  if (bad.length) {
    bad.forEach(s => warns.push(`status === '${s}' used in patch but '${s}' is not in DeliveryStatus enum`));
    return false;
  }
  return true;
});

// ── 4. fromDbOrder maps all DeliveryOrder required fields ────────────────────
const appSource   = read('src/App.tsx');
const orderBlock  = typesSource.match(/interface DeliveryOrder\s*\{([^}]+)\}/)?.[1] ?? '';
const requiredFields = [...orderBlock.matchAll(/^\s+(\w+)\s*:/gm)]
  .map(m => m[1])
  .filter(f => !orderBlock.match(new RegExp(`${f}\\?:`)));  // non-optional only
const fromDbBlock = appSource.match(/function fromDbOrder[\s\S]*?^}/m)?.[0] ?? '';

check('CHECK 4: fromDbOrder() maps all required DeliveryOrder fields', warns => {
  const missing = requiredFields.filter(f => !fromDbBlock.includes(f + ':') && !fromDbBlock.includes(f + ' '));
  if (missing.length) {
    missing.forEach(f => warns.push(`Required field '${f}' not found in fromDbOrder()`));
    return false;
  }
  warns.push(INFO(`Required fields checked: ${requiredFields.join(', ')}`).slice(3));
  return true;
});

// ─────────────────────────────────────────────────────────────────────────────
console.log('\n' + '─'.repeat(60));
if (failures > 0) {
  console.log(`\x1b[31m\x1b[1m  ${failures} check${failures > 1 ? 's' : ''} failed — fix before deploying.\x1b[0m\n`);
  process.exit(1);
} else {
  console.log(`\x1b[32m\x1b[1m  All checks passed.\x1b[0m\n`);
}
