import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PromptTuner } from '../src/components/PromptTuner';
import { generateAvatars } from '../src/lib/generate';

jest.mock('../src/lib/generate', () => ({ ...jest.requireActual('../src/lib/generate'), generateAvatars: jest.fn() }));
const generate = generateAvatars as jest.MockedFunction<typeof generateAvatars>;
let verify: (token: string) => void;
beforeEach(() => {
  localStorage.clear();
  generate.mockReset();
  window.turnstile = { render: jest.fn((_element, options) => { verify = options.callback as (token: string) => void; return 'widget'; }), reset: jest.fn(), remove: jest.fn() };
});

it('restores a saved collection and keeps it downloadable after remount', async () => {
  generate.mockResolvedValue({ usedProxy: true, images: ['data:image/jpeg;base64,YQ=='] });
  const first = render(<PromptTuner />);
  act(() => verify('verified-token'));
  await userEvent.click(screen.getByRole('button', { name: /generate avatars/i }));
  await screen.findByRole('img', { name: /generated avatar/i });
  first.unmount();
  render(<PromptTuner />);
  expect(await screen.findByRole('img', { name: /generated avatar/i })).toHaveAttribute('src', 'data:image/jpeg;base64,YQ==');
  expect(screen.getByRole('img', { name: /avatar preview/i })).toHaveAttribute('src', 'data:image/jpeg;base64,YQ==');
  expect(screen.getByRole('button', { name: /download all avatars/i })).toBeVisible();
});

it('warns without losing the image if browser storage is full', async () => {
  const save = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
  try {
    generate.mockResolvedValue({ usedProxy: true, images: ['data:image/jpeg;base64,YQ=='] });
    render(<PromptTuner />);
    act(() => verify('verified-token'));
    await userEvent.click(screen.getByRole('button', { name: /generate avatars/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be saved/i);
    expect(screen.getByRole('img', { name: /generated avatar/i })).toBeVisible();
  } finally { save.mockRestore(); }
});

it('requires verification and renders a generated image', async () => {
  generate.mockResolvedValue({ usedProxy: true, images: ['data:image/jpeg;base64,YQ=='] });
  render(<PromptTuner />);
  const button = screen.getByRole('button', { name: /generate avatars/i });
  expect(button).toBeDisabled();
  act(() => verify('verified-token'));
  await userEvent.click(button);
  expect(generate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ token: 'verified-token', count: 5 }));
  expect(await screen.findByRole('img', { name: /generated avatar/i })).toBeInTheDocument();
  expect(window.turnstile?.reset).toHaveBeenCalledWith('widget');
});

it('shows quota exhaustion visibly and accessibly', async () => {
  generate.mockRejectedValue(new Error('The shared daily quota is exhausted. Please return after 00:00 UTC.'));
  render(<PromptTuner />);
  act(() => verify('verified-token'));
  await userEvent.click(screen.getByRole('button', { name: /generate avatars/i }));
  expect(await screen.findByRole('status')).toHaveTextContent(/shared daily quota is exhausted/i);
  expect(screen.getByRole('status')).toBeVisible();
});

it('keeps earlier avatars and downloads when subsequent generation succeeds or reaches quota', async () => {
  generate.mockResolvedValueOnce({ usedProxy: true, images: ['data:image/jpeg;base64,YQ=='] })
    .mockResolvedValueOnce({ usedProxy: true, images: ['data:image/jpeg;base64,Yg=='] })
    .mockRejectedValueOnce(new Error('Daily limit reached'));
  render(<PromptTuner />);
  const button = screen.getByRole('button', { name: /generate avatars/i });
  act(() => verify('first'));
  await userEvent.click(button);
  expect(await screen.findAllByRole('img', { name: /generated avatar/i })).toHaveLength(1);
  act(() => verify('second'));
  await userEvent.click(button);
  expect(await screen.findAllByRole('img', { name: /generated avatar/i })).toHaveLength(2);
  expect(screen.getByRole('status')).toHaveTextContent('2 avatars in your collection');
  act(() => verify('third'));
  await userEvent.click(button);
  expect(await screen.findByRole('status')).toHaveTextContent('Daily limit reached');
  expect(screen.getAllByRole('img', { name: /generated avatar/i })).toHaveLength(2);
  expect(screen.getByRole('button', { name: /download all avatars/i })).toBeVisible();
});

it('removes an avatar from storage and keeps the remaining collection after reload', async () => {
  localStorage.setItem('facesmith.avatar-collection.v1', JSON.stringify(['data:image/jpeg;base64,YQ==', 'data:image/jpeg;base64,Yg==']));
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
  try {
    const first = render(<PromptTuner />);
    await screen.findAllByRole('img', { name: /generated avatar/i });
    await userEvent.click(screen.getByRole('button', { name: /remove avatar #2/i }));
    expect(screen.getAllByRole('img', { name: /generated avatar/i })).toHaveLength(1);
    expect(screen.getByRole('img', { name: /avatar preview/i })).toHaveAttribute('src', 'data:image/jpeg;base64,YQ==');
    first.unmount();
    render(<PromptTuner />);
    expect(await screen.findAllByRole('img', { name: /generated avatar/i })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: /remove avatar #1/i }));
    expect(screen.queryByRole('img', { name: /generated avatar/i })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('facesmith.avatar-collection.v1')!)).toEqual([]);
  } finally { confirm.mockRestore(); }
});

it('keeps the avatar when deletion is cancelled or storage fails', async () => {
  localStorage.setItem('facesmith.avatar-collection.v1', JSON.stringify(['data:image/jpeg;base64,YQ==']));
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<PromptTuner />);
  const remove = await screen.findByRole('button', { name: /remove avatar #1/i });
  await userEvent.click(remove);
  expect(screen.getByRole('img', { name: /generated avatar/i })).toBeVisible();
  confirm.mockReturnValue(true);
  const save = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('unavailable'); });
  try {
    await userEvent.click(remove);
    expect(screen.getByRole('alert')).toHaveTextContent(/could not be removed/i);
    expect(screen.getByRole('img', { name: /generated avatar/i })).toBeVisible();
  } finally { save.mockRestore(); confirm.mockRestore(); }
});

it('shows and saves each avatar before a partially successful pack ends', async () => {
  let finish: (() => void) | undefined;
  generate.mockImplementation((_plan, options) => new Promise((_resolve, reject) => {
    options.onImage?.('data:image/jpeg;base64,YQ==');
    finish = () => reject(new Error('Daily visitor limit reached. Your generated avatars are saved.'));
  }));
  render(<PromptTuner />);
  act(() => verify('verified-token'));
  await userEvent.click(screen.getByRole('button', { name: /generate avatars/i }));
  expect(await screen.findByRole('img', { name: /generated avatar/i })).toBeVisible();
  expect(JSON.parse(localStorage.getItem('facesmith.avatar-collection.v1')!)).toHaveLength(1);
  await act(async () => finish?.());
  expect(screen.getByRole('status')).toHaveTextContent(/limit reached/i);
  expect(screen.getByRole('button', { name: /download all avatars/i })).toBeVisible();
});
