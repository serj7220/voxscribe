import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

import { installDialogStub } from './dialog-stub';

installDialogStub();

// `findBy*` / `waitFor` wait 3 s instead of RTL's 1 s: a file's first render (router, pages,
// lazy chunks) takes longer than a second when Nx runs every project's tests at once. A passing
// test doesn't wait longer — only a failing one does.
configure({ asyncUtilTimeout: 3000 });

// RTL unmounts automatically only when test globals are enabled; we import from 'vitest' explicitly.
afterEach(() => {
  cleanup();
});
