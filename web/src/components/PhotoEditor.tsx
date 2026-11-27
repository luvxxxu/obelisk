'use client';

import { PhotoEditor as UiPhotoEditor, type PhotoEditorProps } from 'noon-ui';
import { toast } from '@/lib/toast';

export { imageFrom, PHOTO_ACCEPT, photoProblem } from 'noon-ui';

/**
 * Cut a photo into a circle: drag to place it, pinch, scroll or use the slider to zoom.
 * Dropping or pasting another image swaps it in. Saves a 256 px square. Problems show as a toast.
 */
export function PhotoEditor(props: Omit<PhotoEditorProps, 'onError'>) {
  return <UiPhotoEditor {...props} onError={toast.error} />;
}
