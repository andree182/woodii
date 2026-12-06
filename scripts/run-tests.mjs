import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';

function findTests(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findTests(full));
    } else if (entry.name.endsWith('.test.ts')) {
      results.push(full);
    }
  }
  return results.sort();
}

const esbuildBin = join(process.cwd(), 'node_modules', '.bin', 'esbuild');
const testFiles = findTests(join(process.cwd(), 'src'));

if (testFiles.length === 0) {
  console.error('No *.test.ts files found under src/');
  process.exit(1);
}

let failed = false;
for (const file of testFiles) {
  console.log(`\nRunning ${relative(process.cwd(), file)}`);
  try {
    const bundled = execFileSync(esbuildBin, [
      file,
      '--bundle',
      '--platform=node',
      '--format=esm',
    ], { encoding: 'utf8' });
    execFileSync(process.execPath, ['--input-type=module'], {
      input: bundled,
      stdio: ['pipe', 'inherit', 'inherit'],
    });
  } catch {
    failed = true;
  }
}

if (failed) {
  process.exit(1);
}
