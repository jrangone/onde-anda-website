import { env, InferenceSession, Tensor } from './ort.wasm.min.mjs';

const modelSize = 320;
const pixelCount = modelSize * modelSize;
const means = [0.485, 0.456, 0.406];
const deviations = [0.229, 0.224, 0.225];
let session;

env.wasm.numThreads = 1;
env.wasm.wasmPaths = new URL('./', import.meta.url).href;

function getSession() {
  session ??= InferenceSession.create(new URL('./u2netp.onnx', import.meta.url).href, {
    executionProviders: ['wasm'],
  }).catch(error => {
    session = undefined;
    throw error;
  });
  return session;
}

function canvasContext(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d', { willReadFrequently: true });
}

function sampleInput(image) {
  const context = canvasContext(modelSize, modelSize);
  context.drawImage(image, 0, 0, modelSize, modelSize);
  const pixels = context.getImageData(0, 0, modelSize, modelSize).data;
  const rgb = new Float32Array(3 * pixelCount);
  for (let channel = 0; channel < 3; channel++) {
    for (let pixel = 0; pixel < pixelCount; pixel++) {
      rgb[channel * pixelCount + pixel] = (pixels[4 * pixel + channel] / 255 - means[channel]) / deviations[channel];
    }
  }
  return new Tensor('float32', rgb, [1, 3, modelSize, modelSize]);
}

function alphaMask(values) {
  let low = Infinity;
  let high = -Infinity;
  for (const value of values) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  if (!(high - low > 0.01)) throw new Error('Empty cutout mask');
  const context = canvasContext(modelSize, modelSize);
  const mask = context.createImageData(modelSize, modelSize);
  const contrast = high - low;
  for (let pixel = 0; pixel < pixelCount; pixel++) {
    // Drop faint background noise and keep soft edges on the product.
    const alpha = ((values[pixel] - low) / contrast - 0.07) / 0.87;
    mask.data[4 * pixel + 3] = 255 * Math.min(1, Math.max(0, alpha));
  }
  context.putImageData(mask, 0, 0);
  return context.canvas;
}

function alphaCoverage(context) {
  const { width, height } = context.canvas;
  const pixels = context.getImageData(0, 0, width, height).data;
  let transparent = 0;
  let opaque = 0;
  for (let offset = 3; offset < pixels.length; offset += 4) {
    if (pixels[offset] <= 16) transparent++;
    if (pixels[offset] >= 239) opaque++;
  }
  const total = width * height;
  return { background: transparent / total, foreground: opaque / total };
}

export async function makeMerchCutout(bitmap) {
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvasContext(width, height);
  context.drawImage(bitmap, 0, 0, width, height);

  if (alphaCoverage(context).background < 0.01) {
    const model = await getSession();
    const output = model.outputNames[0];
    const results = await model.run({ [model.inputNames[0]]: sampleInput(bitmap) }, [output]);
    context.globalCompositeOperation = 'destination-in';
    context.drawImage(alphaMask(results[output].data), 0, 0, width, height);
  }

  const { background, foreground } = alphaCoverage(context);
  if (background < 0.01 || foreground < 0.01) throw new Error('No clear cutout');
  const bytes = await new Promise(resolve => context.canvas.toBlob(resolve, 'image/png'));
  if (!bytes) throw new Error('No cutout image');
  return { bytes, width, height };
}
