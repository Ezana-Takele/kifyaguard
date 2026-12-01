import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SandboxDemoBar } from './SandboxDemoBar';

afterEach(() => {
  cleanup();
});

describe('SandboxDemoBar', () => {
  it('renders 1-click demo buttons and emits valid CBE payload with expected amount', () => {
    const onSelect = vi.fn();
    render(<SandboxDemoBar expectedAmount={480} onSelectPayload={onSelect} />);

    const validCbeBtn = screen.getByRole('button', { name: 'Valid CBE' });
    fireEvent.click(validCbeBtn);

    expect(onSelect).toHaveBeenCalledTimes(1);
    const payload = onSelect.mock.calls[0][0] as string;
    expect(payload).toContain('https://mbreciept.cbe.com.et/?id=FT26VALID');
    expect(payload).toContain('amt=480');
  });

  it('emits seeded duplicate reference on Duplicate Ref click', () => {
    const onSelect = vi.fn();
    render(<SandboxDemoBar expectedAmount={250} onSelectPayload={onSelect} />);

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Ref' }));
    expect(onSelect).toHaveBeenCalledWith('https://mbreciept.cbe.com.et/?id=FT26SEED0001&amt=250');
  });
});
