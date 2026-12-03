/** Crop a generated avatar to a square and save a compact 300px JPEG in the browser. */
export const resizeAvatar = (source: string): Promise<string> => new Promise((resolve, reject) => {
  const image = new Image();
  image.onerror = () => reject(new Error('Could not decode generated image.'));
  image.onload = () => {
    try {
      const size = Math.min(image.naturalWidth, image.naturalHeight);
      if (!size) throw new Error('Empty image');
      const canvas = document.createElement('canvas');
      canvas.width = 300;
      canvas.height = 300;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      context.drawImage(image, (image.naturalWidth - size) / 2, (image.naturalHeight - size) / 2, size, size, 0, 0, 300, 300);
      const result = canvas.toDataURL('image/jpeg', 0.88);
      if (!result.startsWith('data:image/jpeg;base64,')) throw new Error('JPEG encoding unavailable');
      resolve(result);
    } catch { reject(new Error('Could not resize generated image.')); }
  };
  image.src = source;
});
