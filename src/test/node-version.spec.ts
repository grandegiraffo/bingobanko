import { describe, it, expect } from 'vitest';
import pkg from '../../package.json';
import tsconfigNode from '../../tsconfig.node.json';
import nvmrcRaw from '../../.nvmrc?raw';

function parseVersion(version: string): [number, number, number] {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match) throw new Error(`Not a semver version: ${version}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

const nvmrc = nvmrcRaw.trim().replace(/^v/, '');
const [nodeMajor] = parseVersion(nvmrc);

describe('Node version pins move together', () => {
  it('.nvmrc is an exact version', () => {
    expect(nvmrc).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('engines.node is a caret range on the .nvmrc major that .nvmrc satisfies', () => {
    const engines = pkg.engines.node;
    expect(engines).toMatch(/^\^\d+\.\d+\.\d+$/);
    const [major, minor, patch] = parseVersion(engines);
    expect(major).toBe(nodeMajor);
    const [, nvmrcMinor, nvmrcPatch] = parseVersion(nvmrc);
    expect(nvmrcMinor * 1e6 + nvmrcPatch).toBeGreaterThanOrEqual(minor * 1e6 + patch);
  });

  it('@types/node matches the .nvmrc major', () => {
    expect(parseVersion(pkg.devDependencies['@types/node'])[0]).toBe(nodeMajor);
  });

  it('tsconfig.node.json extends the @tsconfig/nodeNN base for the .nvmrc major', () => {
    const base = `@tsconfig/node${nodeMajor}`;
    expect(tsconfigNode.extends).toBe(`${base}/tsconfig.json`);
    expect(pkg.devDependencies).toHaveProperty(base);
  });
});
