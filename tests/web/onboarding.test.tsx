// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Onboarding } from '../../web/Onboarding.js';

describe('onboarding', () => {
  it('shows the affected directory and requires an explicit initialize action', () => {
    const initialize = vi.fn();
    render(<Onboarding repository="D:\Practice" onInitialize={initialize} />);
    expect(screen.getByText('D:\\Practice')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '初始化练习仓库' }));
    expect(initialize).toHaveBeenCalledOnce();
  });
});
