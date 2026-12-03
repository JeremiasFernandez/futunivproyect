import { newId } from './ids.js';
import { DomainError } from './errors.js';

const MAX_IMAGE_CHARS = 1_500_000; // ~1.1 MB de imagen ya reducida

export function isImageURL(src) {
  try { return ['http:','https:'].includes(new URL(src).protocol); } catch { return false; }
}

export function validateImage(dataUrl) {
  if (dataUrl === undefined || dataUrl === null) return;
  if (typeof dataUrl !== 'string' || (!dataUrl.startsWith('data:image/') && !isImageURL(dataUrl))) {
    throw new DomainError('La imagen no es válida.', 'BAD_IMAGE');
  }
  if (dataUrl.length > MAX_IMAGE_CHARS) throw new DomainError('La imagen es demasiado pesada.', 'IMAGE_TOO_BIG');
}

// image: undefined = no tocar, null = quitar, string = nueva imagen (data URL).
export function setEntityImage(state, entity, image) {
  if (image === undefined) return;
  if (entity.imageId) {
    state.remove('assets', entity.imageId);
    entity.imageId = null;
  }
  if (typeof image === 'string') {
    const asset = state.put('assets', { id: newId('a_'), dataUrl: image });
    entity.imageId = asset.id;
  }
}
