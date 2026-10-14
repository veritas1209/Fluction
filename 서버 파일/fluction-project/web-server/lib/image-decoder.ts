import sharp from 'sharp';

// Applies independently to every server bundle that decodes user/GPU input.
sharp.block({ operation: ['VipsForeignLoadSvg'] });

export function assertRasterSignature(source: Buffer) {
  const png = source.length >= 8 && source.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpeg = source.length >= 3 && source[0] === 0xff && source[1] === 0xd8 && source[2] === 0xff;
  const webp = source.length >= 12 && source.toString('ascii', 0, 4) === 'RIFF' && source.toString('ascii', 8, 12) === 'WEBP';
  if (!png && !jpeg && !webp) throw new Error('Unsupported raster signature');
}
export default sharp;
