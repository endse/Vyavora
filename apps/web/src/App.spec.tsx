import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from './App';

afterEach(() => {
  cleanup();
});

describe('App shell', () => {
  it('renders Dark Graphite / Electric Lime theme shell tokens', () => {
    const { container } = render(<App apiStatus="ok" />);
    const shell = container.querySelector('[data-testid="vyavora-shell"]');
    expect(shell).not.toBeNull();
    expect(shell?.getAttribute('data-theme')).toBe('dark-graphite');
    expect(shell?.getAttribute('data-bg-canvas')).toBe('#15191D');
    expect(shell?.getAttribute('data-accent-primary')).toBe('#A3E635');
  });

  it('displays the AI workspace header and INR-only badge', () => {
    render(<App apiStatus="ok" />);
    expect(screen.getByRole('heading', { name: /Vyavora AI Workspace/i })).toBeTruthy();
    expect(screen.getByText(/INR Only/i)).toBeTruthy();
  });

  it('displays the API status indicator for ok, degraded, and checking states', () => {
    const { rerender } = render(<App apiStatus="checking" />);
    expect(screen.getByTestId('api-status').textContent).toMatch(/checking/i);

    rerender(<App apiStatus="ok" />);
    expect(screen.getByTestId('api-status').textContent).toMatch(/online|ok/i);

    rerender(<App apiStatus="degraded" />);
    expect(screen.getByTestId('api-status').textContent).toMatch(/offline|degraded/i);
  });
});
