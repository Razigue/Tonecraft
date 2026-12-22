/**
 * The invariants that have no other home.
 *
 * `schema/validate.ts` holds the rules the schema must satisfy on its own. This
 * adds the ones that span files, and that used to be caught only by playing:
 *
 * - every live parameter is reachable in the interface and applied by the
 *   engine, so a fader cannot exist that drives nothing, and a parameter cannot
 *   exist that no fader reaches;
 * - every preset names parameters, a capture and a cabinet that exist.
 *
 * Each of these fails silently in the product. A preset naming a capture that
 * is not installed does not throw — it plays the wrong amplifier.
 *
 * Usage:  npm run check
 */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PARAMS, STAGES } from '../schema/params.ts';
import { validateSchema } from '../schema/validate.ts';
import { generateHeader, GENERATED_HEADER } from '../schema/generate.ts';
import { PRESETS, DEFAULT_PRESET } from '../app/presets.ts';
import { HEADS, headOf } from '../app/heads.ts';
import { CABS } from '../engine/ir.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors: string[] = [];

validateSchema();

const declared = new Set(PARAMS.map((p) => p.id));
const bypass = new Set(STAGES.map((s) => s.bypassParam).filter((s): s is string => s !== null));

/** Controls are declared directly or in a Svelte each block, in the rig's bands. */
const rig = ['app/Rig.svelte', 'app/ChainStrip.svelte', 'app/AmpHead.svelte']
  .map((file) => readFileSync(join(ROOT, file), 'utf8')).join('\n');
const onFaders = [
  ...[...rig.matchAll(/<Knob\s+(?:compact(?:=\{[^}]*\})?\s+)?param=\{param\('([^']+)'\)\}/g)].map(m => m[1]!),
  ...[...rig.matchAll(/\{#each \[([^\]]+)\] as id\}<Knob/g)]
    .flatMap(m => [...m[1]!.matchAll(/'([^']+)'/g)].map(x => x[1]!)),
  // A head is a photograph with the controls placed on it, so what it shows is
  // a table of ids (`PLATE`, AmpHead.svelte) rather than seven tags; the pedals
  // behind the band's one key are a table for the same reason. Both are still
  // the source that renders, so reading them keeps this check honest.
  ...[...rig.matchAll(/const PLATE: readonly string\[\] = \[([^\]]+)\]/g)]
    .flatMap(m => [...m[1]!.matchAll(/'([^']+)'/g)].map(x => x[1]!)),
  ...[...rig.matchAll(/knobs: \[([^\]]+)\]/g)]
    .flatMap(m => [...m[1]!.matchAll(/'([^']+)'/g)].map(x => x[1]!)),
];

/**
 * What the chain actually applies: the cases of tc_set_param in dsp/chain.cpp.
 * Both hosts run that one chain, so this is the whole answer for both.
 */
const chain = readFileSync(join(ROOT, 'dsp/chain.cpp'), 'utf8');
const applied = new Set([...chain.matchAll(/case TC_P_([A-Z0-9_]+):/g)].map((m) => m[1]!.toLowerCase()));

/** AD-7: the C++ header is generated from the schema, never edited by hand. */
if (readFileSync(GENERATED_HEADER, 'utf8') !== generateHeader()) {
  errors.push('dsp/chain.generated.h does not match the schema — run `npm run generate` (and never edit it by hand)');
}

for (const id of onFaders) {
  if (!declared.has(id)) errors.push(`the rig shows a control for "${id}", which the schema does not declare`);
}
for (const id of applied) {
  if (!declared.has(id)) errors.push(`the engine applies "${id}", which the schema does not declare`);
}
for (const p of PARAMS) {
  if (p.deprecated === true || bypass.has(p.id) || p.unit === 'bool') continue;
  if (!onFaders.includes(p.id)) errors.push(`"${p.id}" is live in the schema but has no control in the rig`);
  if (!applied.has(p.id)) errors.push(`"${p.id}" is live in the schema but the engine never applies it`);
}

const catalog = JSON.parse(
  readFileSync(join(ROOT, 'public/models/index.json'), 'utf8'),
) as { models: { file: string }[] };
const captures = new Set(catalog.models.map((m) => m.file));
const cabs = new Set(CABS.map((c) => c.id));

for (const preset of PRESETS) {
  for (const id of Object.keys(preset.values)) {
    if (!declared.has(id)) errors.push(`preset "${preset.name}" sets "${id}", which the schema does not declare`);
    const p = PARAMS.find((q) => q.id === id)!;
    const v = preset.values[id]!;
    if (v < p.min || v > p.max) {
      errors.push(`preset "${preset.name}" sets ${id} to ${v}, outside [${p.min}, ${p.max}]`);
    }
  }
  if (!captures.has(preset.capture)) {
    errors.push(`preset "${preset.name}" names capture "${preset.capture}", which is not installed`);
  }
  if (!cabs.has(preset.cab)) {
    errors.push(`preset "${preset.name}" names cabinet "${preset.cab}", which does not exist`);
  }
  // A channel switch that cannot show the capture it opens on shows nothing lit.
  if (preset.channels !== undefined) {
    for (const c of preset.channels) {
      if (!captures.has(c.capture)) {
        errors.push(`preset "${preset.name}" channel "${c.id}" names capture "${c.capture}", which is not installed`);
      }
    }
    if (!preset.channels.some((c) => c.capture === preset.capture)) {
      errors.push(`preset "${preset.name}" opens on "${preset.capture}", which is not one of its channels`);
    }
  }
}

/** A head follows the capture: each names one installed, and no two share it. */
for (const head of HEADS) {
  for (const c of head.captures) {
    if (!captures.has(c)) errors.push(`head "${head.name}" is worn by "${c}", which is not installed`);
    if (headOf(c) !== head) errors.push(`capture "${c}" is given to more than one head`);
  }
}

/**
 * The schema's defaults are the default preset. Both files say so in prose, and
 * prose does not fail a build: drifting apart means a fader's double-click
 * resets to a value the preset never had.
 */
const fallback = PRESETS.find((p) => p.name === DEFAULT_PRESET);
if (fallback === undefined) {
  errors.push(`DEFAULT_PRESET names "${DEFAULT_PRESET}", which is not in PRESETS`);
} else {
  for (const [id, v] of Object.entries(fallback.values)) {
    const p = PARAMS.find((q) => q.id === id);
    if (p !== undefined && p.default !== v) {
      errors.push(`${id} defaults to ${p.default}, but the "${DEFAULT_PRESET}" preset sets ${v}`);
    }
  }
}

/** Every capture names a cabinet that exists, and carries a measured trim. */
const full = JSON.parse(readFileSync(join(ROOT, 'public/models/index.json'), 'utf8')) as {
  models: { file: string; name: string; cab: string; trimDb?: number }[];
};
for (const m of full.models) {
  if (!cabs.has(m.cab)) errors.push(`capture "${m.file}" names cabinet "${m.cab}", which does not exist`);
  if (typeof m.trimDb !== 'number') {
    errors.push(`capture "${m.file}" has no measured trim — run \`npm run calibrate\``);
  }
}

if (errors.length > 0) {
  console.error(`\n${errors.length} invariant(s) broken:\n${errors.map((e) => `  - ${e}`).join('\n')}\n`);
  process.exit(1);
}
console.log(`check: ${PARAMS.length} parameters, ${STAGES.length} stages, ${PRESETS.length} presets, ` +
  `${full.models.length} captures, ${CABS.length} cabinets — consistent`);
