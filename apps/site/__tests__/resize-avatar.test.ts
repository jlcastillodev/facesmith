import { resizeAvatar } from '../src/lib/resize-avatar';

it('crops and encodes a square 300px JPEG', async () => {
  const originalImage = global.Image;
  const drawImage = jest.fn();
  const context = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  const encode = jest.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
    expect([this.width, this.height]).toEqual([300, 300]);
    return 'data:image/jpeg;base64,YQ==';
  });
  class MockImage {
    naturalWidth = 640;
    naturalHeight = 480;
    onload: (() => void) | null = null;
    set src(_value: string) { this.onload?.(); }
  }
  global.Image = MockImage as unknown as typeof Image;
  try {
    expect(await resizeAvatar('data:image/jpeg;base64,YQ==')).toBe('data:image/jpeg;base64,YQ==');
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 80, 0, 480, 480, 0, 0, 300, 300);
  } finally { global.Image = originalImage; context.mockRestore(); encode.mockRestore(); }
});
