export function describe(name: string, fn: () => void) {
  console.log(`\n\x1b[36m=== ${name} ===\x1b[0m`);
  fn();
}

export function it(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  \x1b[32m✓\x1b[0m ${name}`);
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    console.error(`  \x1b[31m✗\x1b[0m ${name}`);
    console.error(`    Error: ${error.message}`);
    if (error.stack) {
      const relevantStack = error.stack.split('\n').slice(0, 3).join('\n    ');
      console.error(`    Stack:\n    ${relevantStack}`);
    }
    const g = globalThis as { process?: { exitCode?: number } };
    if (g.process) {
      g.process.exitCode = 1;
    }
  }
}

export const expect = (val: unknown) => ({
  toBeDefined: () => {
    if (val === undefined || val === null) {
      throw new Error(`Expected defined value but got ${val}`);
    }
  },
  toBe: (other: unknown) => {
    if (val !== other) {
      throw new Error(`Expected ${String(val)} to be ${String(other)}`);
    }
  },
  toBeGreaterThan: (other: number) => {
    if (typeof val !== 'number' || !(val > other)) {
      throw new Error(`Expected ${String(val)} to be greater than ${other}`);
    }
  },
  toBeCloseTo: (other: number, precision: number = 2) => {
    if (typeof val !== 'number') {
      throw new Error(`Expected number close to ${other} but got ${String(val)}`);
    }
    const diff = Math.abs(val - other);
    const threshold = Math.pow(10, -precision) / 2;
    if (diff > threshold) {
      throw new Error(`Expected ${val} to be close to ${other} (diff ${diff} exceeds threshold ${threshold})`);
    }
  },
});
