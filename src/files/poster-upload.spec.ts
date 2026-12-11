import { HttpStatus } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { CatalogHttpException } from '../common/catalog/catalog-response.js';
import {
  POSTER_MAX_BYTES,
  validatePosterUpload,
  type UploadedPosterFile,
} from './poster-upload.js';

function poster(mimetype: string, buffer: Buffer): UploadedPosterFile {
  return {
    buffer,
    mimetype,
    originalname: 'poster.jpg',
    size: buffer.length,
  };
}

describe('poster upload validation', () => {
  it('accepts a declared JPEG with a matching file signature', () => {
    expect(
      validatePosterUpload(
        poster('image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0x00])),
      ).mimeType,
    ).toBe('image/jpeg');
  });

  it('rejects unsupported types and content-type mismatches', () => {
    for (const file of [
      poster('image/gif', Buffer.from('GIF89a')),
      poster('image/png', Buffer.from([0xff, 0xd8, 0xff, 0x00])),
    ]) {
      try {
        validatePosterUpload(file);
        throw new Error('Expected invalid poster to be rejected.');
      } catch (error) {
        expect(error).toBeInstanceOf(CatalogHttpException);
        expect((error as CatalogHttpException).getStatus()).toBe(
          HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        );
      }
    }
  });

  it('rejects posters larger than 5 MB', () => {
    try {
      validatePosterUpload(
        poster('image/png', Buffer.alloc(POSTER_MAX_BYTES + 1)),
      );
      throw new Error('Expected oversized poster to be rejected.');
    } catch (error) {
      expect(error).toBeInstanceOf(CatalogHttpException);
      expect((error as CatalogHttpException).getStatus()).toBe(
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    }
  });
});
