import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// RTL unmounts automatically only when test globals are enabled; we import from 'vitest' explicitly.
afterEach(() => {
  cleanup();
});
