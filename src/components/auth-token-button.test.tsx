import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAuthToken, setAuthToken } from '@/lib/auth';
import { AuthTokenButton } from './auth-token-button';

describe('AuthTokenButton', () => {
  afterEach(() => sessionStorage.clear());

  it('replaces the token and loads the page data again', () => {
    setAuthToken('old');
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    render(
      <QueryClientProvider client={queryClient}>
        <AuthTokenButton />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Auth token' }));
    const input = screen.getByLabelText('Token');
    expect(input).toHaveValue('old');
    expect(input).toHaveAttribute('type', 'password');
    fireEvent.change(input, { target: { value: ' new ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(getAuthToken()).toBe('new');
    expect(invalidate).toHaveBeenCalledOnce();
  });
});
