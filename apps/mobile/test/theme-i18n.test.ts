import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { contrast, darkColors, lightColors, TEXT_PAIRS } from '../src/palette';
import { areas, en, it } from '../src/i18n/translations';
import { LOCAL_ERRORS } from '../src/secret/errors';
import { translate } from '../src/i18n/translate';

test('every text colour is readable on its background in both themes', () => {
  for (const [name, colors] of Object.entries({ light: lightColors, dark: darkColors })) {
    for (const [text, background] of TEXT_PAIRS) {
      const ratio = contrast(colors[text], colors[background]);
      assert.ok(ratio >= 4.5, `${name}: ${text} on ${background} is ${ratio.toFixed(2)}`);
    }
  }
  assert.deepEqual(Object.keys(lightColors).sort(), Object.keys(darkColors).sort());
});

test('every secret chat error has a text', () => {
  for (const code of LOCAL_ERRORS) assert.ok(`error.${code}` in it, code);
});

const params = (text: string) => [...new Set(text.match(/:[a-zA-Z]+|\{\w+\}/g) ?? [])].sort();

test('Italian and English have the same keys and the same parameters', () => {
  assert.deepEqual(Object.keys(it).sort(), Object.keys(en).sort());
  for (const key of Object.keys(it) as Array<keyof typeof it>) {
    assert.ok(it[key].trim() && en[key].trim(), `${key} is empty`);
    assert.deepEqual(params(it[key]), params(en[key]), key);
  }
});

test('no key is defined in two areas, and plurals come in pairs', () => {
  const seen = new Map<string, string>();
  for (const [area, words] of Object.entries(areas)) {
    for (const key of Object.keys(words.it)) {
      assert.ok(!seen.has(key), `${key} is in ${seen.get(key)} and ${area}`);
      seen.set(key, area);
    }
  }
  for (const key of seen.keys()) {
    if (key.startsWith('error.')) continue; // server codes, not plurals
    const pair = key.endsWith('_one') ? key.replace(/_one$/, '_other') : key.endsWith('_other') ? key.replace(/_other$/, '_one') : null;
    if (pair) assert.ok(seen.has(pair), `${pair} is missing`);
  }
});

test('translate fills parameters and picks the plural', () => {
  assert.notEqual(translate('en', 'common.unread', { count: 1 }), translate('en', 'common.unread', { count: 2 }));
  assert.match(translate('en', 'common.unread', { count: 7 }), /7/);
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

test('files that follow the theme never use the fixed light colours', () => {
  const root = join(__dirname, '..');
  const files = [...sources(join(root, 'src/ui')), ...['app/_layout.tsx', 'app/login.tsx', 'app/register.tsx', 'app/recover.tsx',
    'src/toast.tsx', 'src/components/AuthShell.tsx', 'src/components/RecoveryCodeList.tsx'].map((f) => join(root, f))];
  const fixed = files.filter((file) => /import \{[^}]*\b(colors|shadow)\b[^}]*\} from '[^']*\/theme'/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(fixed, []);
});

test('optional native modules are never imported at the top of a file', () => {
  const root = join(__dirname, '..');
  const banned = /^import (?!type)[^;]*from '(expo-(?:audio|video|haptics|notifications|device|updates|image-picker|image-manipulator|document-picker|sharing|clipboard))'/gm;
  const found = [...sources(join(root, 'src')), ...sources(join(root, 'app'))].flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(banned)].map((m) => `${file.slice(root.length + 1)}: ${m[1]}`));
  assert.deepEqual(found, []);
});
