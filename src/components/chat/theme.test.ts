import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** O chat usa só os tokens do tema: nada de cor fixa, para o branding e o modo escuro valerem. */
const folder = join(process.cwd(), 'src/components/chat');
const files = readdirSync(folder).filter((file) => !file.endsWith('.test.ts'));

describe('tema do assistente', () => {
  it.each(files)('%s não tem cor fixa nem HTML injetado', (file) => {
    const source = readFileSync(join(folder, file), 'utf8');
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsl\(/);
    expect(source).not.toContain('dangerouslySetInnerHTML');
  });
});
