import { describe, expect, it } from 'vitest';
import { openfluxCmd } from '../src/commands/catalog-openflux.js';

const script = typeof openfluxCmd.script === 'string' ? openfluxCmd.script : '';

describe('установка OpenFlux', () => {
  it('автообновление ядра выключено, транспорты в конфиге установщика, комнат Avito нет', () => {
    expect(script).toContain("printf 'autoupdate=no\\n'");
    for (const k of ['telemost', 'boards']) expect(script).toContain(`'${k}=%s\\n'`);
    expect(script).not.toMatch(/avito/i);
    expect(openfluxCmd.params.some((p) => p.name === 'OF_AUTOUPDATE')).toBe(false);
  });
});
