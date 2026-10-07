import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StatusBadge } from './StatusBadge';

describe('StatusBadge', () => {
  it('renders the loading state', () => {
    render(<StatusBadge state="loading" />);

    expect(screen.getByRole('status').textContent).toBe('Checking API…');
  });

  it('renders the ok state with the version', () => {
    render(<StatusBadge state="ok" version="1.2.3" />);

    expect(screen.getByRole('status').textContent).toBe('API ok · v1.2.3');
  });

  it('renders the error state with the message', () => {
    render(<StatusBadge state="error" message="Internal server error" />);

    expect(screen.getByRole('status').textContent).toBe('API unavailable: Internal server error');
  });
});
