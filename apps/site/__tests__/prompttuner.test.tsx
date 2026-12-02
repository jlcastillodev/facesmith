import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PromptTuner } from '../src/components/PromptTuner';
import { generateAvatars } from '../src/lib/generate';

jest.mock('../src/lib/generate', () => ({ ...jest.requireActual('../src/lib/generate'), generateAvatars: jest.fn() }));
const generate = generateAvatars as jest.MockedFunction<typeof generateAvatars>;
let verify: (token: string) => void;
beforeEach(() => {
  generate.mockReset();
  window.turnstile = { render: jest.fn((_element, options) => { verify = options.callback as (token: string) => void; return 'widget'; }), reset: jest.fn(), remove: jest.fn() };
});

it('requires verification and renders a generated image', async () => {
  generate.mockResolvedValue({ usedProxy: true, images: ['data:image/jpeg;base64,YQ=='] });
  render(<PromptTuner />);
  const button = screen.getByRole('button', { name: /generate a new batch/i });
  expect(button).toBeDisabled();
  act(() => verify('verified-token'));
  await userEvent.click(button);
  expect(generate).toHaveBeenCalledWith(expect.anything(), { token: 'verified-token' });
  expect(await screen.findByRole('img', { name: /generated avatar/i })).toBeInTheDocument();
  expect(window.turnstile?.reset).toHaveBeenCalledWith('widget');
});

it('shows quota exhaustion visibly and accessibly', async () => {
  generate.mockRejectedValue(new Error('The shared daily quota is exhausted. Please return after 00:00 UTC.'));
  render(<PromptTuner />);
  act(() => verify('verified-token'));
  await userEvent.click(screen.getByRole('button', { name: /generate a new batch/i }));
  expect(await screen.findByRole('status')).toHaveTextContent(/shared daily quota is exhausted/i);
  expect(screen.getByRole('status')).toBeVisible();
});
