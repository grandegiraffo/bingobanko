import { describe, it, expect } from 'vitest';
import renovate from '../../.github/renovate.json';
import workspaceYaml from '../../pnpm-workspace.yaml?raw';

function workspaceReleaseAge(): number {
  const match = /^minimumReleaseAge:\s*(\d+)\s*$/m.exec(workspaceYaml);
  if (!match) throw new Error('minimumReleaseAge not found in pnpm-workspace.yaml');
  return Number(match[1]);
}

function workspaceReleaseAgeExclude(): string[] {
  const match = /^minimumReleaseAgeExclude:\s*\n((?:[ \t]+-.*\n?)+)/m.exec(workspaceYaml);
  if (!match) throw new Error('minimumReleaseAgeExclude not found in pnpm-workspace.yaml');
  return match[1]
    .split('\n')
    .map((line) => line.replace(/^\s*-\s*/, '').trim())
    .filter(Boolean)
    .map((item) => item.replace(/^['"](.*)['"]$/, '$1'));
}

describe('renovate.json mirrors pnpm-workspace.yaml', () => {
  it('uses the same minimumReleaseAge', () => {
    expect(renovate.minimumReleaseAge).toBe(`${workspaceReleaseAge()} minutes`);
  });

  it('exempts the same packages from the release age gate', () => {
    const exemptRule = renovate.packageRules.find(
      (rule) => 'minimumReleaseAge' in rule && rule.minimumReleaseAge === null,
    );
    expect(exemptRule?.matchPackageNames?.slice().sort()).toEqual(
      workspaceReleaseAgeExclude().sort(),
    );
  });
});
