import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TeamLogo } from './TeamLogo';

describe('TeamLogo', () => {
  it('uses the first two team-name characters when no logo was uploaded', () => {
    render(<TeamLogo name="26新材能新生" />);
    expect(screen.getByRole('img', { name: '26新材能新生队徽占位' })).toHaveTextContent('26');
    expect(document.querySelector('img')).toBeNull();
  });
  it('retries a failed image once, then replaces it with the same fallback', () => {
    render(<TeamLogo name="26新材能新生" src="/missing.webp" />);
    fireEvent.error(screen.getByRole('img', { name: '26新材能新生' }));
    expect(screen.getByRole('img', { name: '26新材能新生' })).toHaveAttribute('src', expect.stringContaining('image_retry='));
    fireEvent.error(screen.getByRole('img', { name: '26新材能新生' }));
    expect(screen.getByRole('img', { name: '26新材能新生队徽占位' })).toHaveTextContent('26');
    expect(document.querySelector('img')).toBeNull();
  });
  it('loads a replacement logo after a previous URL has failed', () => {
    const view = render(<TeamLogo name="球队" src="/missing.webp" />);
    fireEvent.error(screen.getByRole('img'));
    fireEvent.error(screen.getByRole('img'));
    view.rerender(<TeamLogo name="球队" src="/new.webp" />);
    expect(screen.getByRole('img', { name: '球队' })).toHaveAttribute('src', '/new.webp');
  });
});
