const isHeic = async (file) => {
  const slicedBuffer = await file.slice(8, 12).arrayBuffer()
  const brandMajor = new TextDecoder('utf-8')
    .decode(slicedBuffer)
    .replace('\0', ' ')
    .trim();

  switch (brandMajor) {
    case 'mif1':
      return true; // {ext: 'heic', mime: 'image/heif'};
    case 'msf1':
      return true; // {ext: 'heic', mime: 'image/heif-sequence'};
    case 'heic':
    case 'heix':
      return true; // {ext: 'heic', mime: 'image/heic'};
    case 'hevc':
    case 'hevx':
      return true; // {ext: 'heic', mime: 'image/heic-sequence'};
  }

  return false;
};

// Lazy-load worker to avoid initialization issues on load
let worker;
const loadWorker = () => {
    if (!worker) {
        const workerFileContent = WORKER_FILE_CONTENT
        const workerBlob = new Blob([workerFileContent], {type: 'application/javascript'})
        worker = new Worker(URL.createObjectURL(workerBlob))
        worker.onerror = (error) => console.error('Worker error:', error)
    }
    return worker
}

// Resolves with ImageData, or with an ImageBitmap made in the worker when
// `bitmap` is true. `buffer` is transferred to the worker.
const decodeBuffer = async (buffer, bitmap, options) => {
	return new Promise((resolve, reject) => {
    loadWorker()
		const id = (Math.random() * new Date().getTime()).toString();
		const message = { id, buffer, bitmap, options };
    worker.postMessage(message, [buffer]);
    const handleEvent = (event) => {
      if (event.data.id === id) {
        event.currentTarget.removeEventListener("message", handleEvent);
        event.currentTarget.removeEventListener("error", handleError);
        if (event.data.error) {
          return reject(event.data.error);
        }
        if (event.data.bitmap) {
          return resolve(event.data.bitmap);
        }
        return resolve(new ImageData(event.data.data, event.data.width, event.data.height));
      }
    }
    const handleError = (event) => {
      event.currentTarget.removeEventListener("message", handleEvent);
      event.currentTarget.removeEventListener("error", handleError);
      // The worker failed to start (e.g. blocked by a Content Security Policy)
      // or crashed. Drop it so the next call starts a new one instead of
      // waiting forever on this one.
      if (worker === event.currentTarget) {
        worker.terminate();
        worker = undefined;
      }
      return reject(new Error(event.message || "heic-to: the conversion worker failed"));
    }
    worker.addEventListener("message", handleEvent);
    worker.addEventListener("error", handleError);
	});
}

const encodeByCanvas = async (imageBuffer) => {
  const imageData = await decodeBuffer(imageBuffer)

  const canvas = document.createElement('canvas');
  canvas.width = imageData.width;
  canvas.height = imageData.height;

  const ctx = canvas.getContext('2d')
  ctx.putImageData(imageData, 0, 0)
  return canvas;
};

const releaseCanvas = (canvas) => {
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    ctx && ctx.clearRect(0, 0, 1, 1);
}

const heicTo = async ({blob, type, quality, options}) => {
  if (type == "bitmap") {
    const imageBuffer = await blob.arrayBuffer();
    return decodeBuffer(imageBuffer, true, options);
  } else {
    const imageBuffer = await blob.arrayBuffer()
    let canvas;
    try {
      canvas = await encodeByCanvas(imageBuffer);
      return await new Promise((resolve, reject) => canvas.toBlob(blob => {
        if (blob != null)
          resolve(blob);
        else
          reject(`Can't convert canvas to blob.`);
      }, type, quality));
    } finally {
      if (canvas) releaseCanvas(canvas);
    }
  }
};

export {
  isHeic,
  heicTo,
}