import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');
const distDir = path.join(rootDir, 'dist');

const MODULE_ORDER = [
  'prng.js',
  'linalg.js',
  'substrates.js',
  'petri.js',
  'signals_neuro.js',
  'genome.js',
  'archive.js',
  'audio.js',
  'renderer.js',
  'benchmark.js',
  'app.js',
];

function stripModuleSyntax(code) {
  // Remove single-line and multi-line import statements
  let out = code.replace(/^\s*import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];?\s*$/gm, '');
  out = out.replace(/^\s*import\s+['"][^'"]+['"];?\s*$/gm, '');
  // Remove export keywords on declarations
  out = out.replace(/^(\s*)export\s+(?=(?:function|class|const|let|var|async\s+function)\b)/gm, '$1');
  // Remove export default / named export blocks if any
  out = out.replace(/^\s*export\s*\{[\s\S]*?\};?\s*$/gm, '');
  return out;
}

async function build() {
  const html = await readFile(path.join(publicDir, 'index.html'), 'utf8');
  const css = await readFile(path.join(publicDir, 'styles.css'), 'utf8');

  const chunks = [];
  for (const file of MODULE_ORDER) {
    const raw = await readFile(path.join(publicDir, 'js', file), 'utf8');
    chunks.push(`// ===== ${file} =====\n${stripModuleSyntax(raw)}`);
  }

  const bundledJs = `(() => {\n'use strict';\n${chunks.join('\n\n')}\n})();\n`;

  await mkdir(distDir, { recursive: true });
  await writeFile(path.join(distDir, 'bundle.check.js'), bundledJs, 'utf8');

  // Inline CSS and JS cleanly into index.html
  let standalone = html.replace(
    '<link rel="stylesheet" href="./styles.css">',
    () => `<style>\n${css}\n</style>`
  );
  standalone = standalone.replace(
    '<script type="module" src="./js/app.js"></script>',
    () => `<script>\n${bundledJs}\n</script>`
  );

  // Use safe fallback for history.replaceState on sandboxed srcdoc/file previews
  standalone = standalone.replace(
    "history.replaceState(null, '', `#genome=${encoded}`);",
    "try { history.replaceState(null, '', `#genome=${encoded}`); } catch {}"
  );

  const outPath = path.join(distDir, 'mathogenesis-picbreeder.standalone.html');
  await writeFile(outPath, standalone, 'utf8');
  console.log(`Built standalone HTML: ${outPath} (${standalone.length} bytes)`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
