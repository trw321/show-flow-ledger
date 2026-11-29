import { resizeImageForStorage } from './imageResize';
import { uploadStub } from './stubStorage';

/**
 * A claim pay stub's picture, made small and put in the account's private
 * stub storage (the same place a shift's stub photo goes). Returns the
 * reference the stub keeps, or null when it couldn't be saved: the stub
 * itself is kept either way.
 */
export async function saveClaimStubPhoto(image: string, userId: string, name: string): Promise<string | null> {
  try {
    const blob = await (await fetch(image)).blob();
    const small = await resizeImageForStorage(new File([blob], 'stub.jpg', { type: blob.type || 'image/jpeg' }));
    return await uploadStub(small, userId, name);
  } catch (err) {
    console.error('[claimStubPhoto] could not save', err);
    return null;
  }
}
