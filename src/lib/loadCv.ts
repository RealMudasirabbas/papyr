// Loads OpenCV (about 10 MB) only when it's first needed, then reuses it.
import opencvUrl from '@techstark/opencv-js/dist/opencv.js?url';
import type { Cv } from './cv';

let promise: Promise<Cv> | null = null;

export function loadCv(): Promise<Cv> {
  promise ??= new Promise<Cv>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = opencvUrl;
    s.async = true;
    s.onload = async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let cv = (window as any).cv;
      if (cv && typeof cv.then === 'function') cv = await cv; // newer builds hand back a promise
      if (cv?.Mat) resolve(cv);
      else if (cv) cv.onRuntimeInitialized = () => resolve(cv);
      else reject(new Error('The image engine did not start'));
    };
    s.onerror = () => {
      promise = null;
      reject(new Error('Could not load the image engine. Check your connection and try again.'));
    };
    document.head.appendChild(s);
  });
  return promise;
}
