// Minimal type surface for `bun test` used by the unit tests.
// Bun executes the tests; TypeScript only needs these declarations to typecheck them.
declare module "bun:test" {
  interface Matchers<T> {
    toBe(expected: T): void;
    toEqual(expected: unknown): void;
    toContain(expected: unknown): void;
    toThrow(expected?: string | RegExp): void;
    toBeNull(): void;
    toBeUndefined(): void;
    toBeGreaterThan(expected: number): void;
    toBeTruthy(): void;
    not: Matchers<T>;
  }
  export function describe(label: string, fn: () => void): void;
  export function test(label: string, fn: () => void | Promise<void>): void;
  export function expect<T>(actual: T): Matchers<T>;
}
