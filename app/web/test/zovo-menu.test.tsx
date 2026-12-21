import { it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ZovoMenu } from '../src/components/ZovoMenu.js';

it('opens the Zovo menu and returns focus on Escape', () => {
  render(<MemoryRouter><ZovoMenu /></MemoryRouter>);
  const button = screen.getByRole('button', { name: 'Zovo menu' });
  fireEvent.click(button);
  for (const name of ['Settings', 'Config', 'GitHub', 'Docs']) {
    expect(screen.getByRole('link', { name }).getAttribute('href')).toBeTruthy();
  }
  fireEvent.keyDown(button, { key: 'Escape' });
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(button);
});
