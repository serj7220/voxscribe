import { describe, expect, it } from 'vitest';

import { OUTPUT_MODES, OutputModeSchema } from './mode';

describe('OutputModeSchema', () => {
  it.each(OUTPUT_MODES)('accepts %j', (mode) => {
    expect(OutputModeSchema.parse(mode)).toBe(mode);
  });

  it.each(['translate', 'Summary', ''])('rejects %j', (mode) => {
    expect(OutputModeSchema.safeParse(mode).success).toBe(false);
  });
});
