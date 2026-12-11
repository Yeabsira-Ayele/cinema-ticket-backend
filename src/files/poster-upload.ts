import { HttpStatus } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { CatalogHttpException } from '../common/catalog/catalog-response.js';
import { validationError } from '../common/catalog/catalog-errors.js';

export const POSTER_MAX_BYTES = 5 * 1024 * 1024;

const posterMimeTypes = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PosterMimeType = (typeof posterMimeTypes)[number];

export interface UploadedPosterFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

export interface ValidatedPoster {
  bytes: Buffer;
  mimeType: PosterMimeType;
  originalName: string;
  checksumSha256: string;
}

export function validatePosterUpload(
  file?: UploadedPosterFile,
): ValidatedPoster {
  if (!file) validationError('A poster file is required.');
  if (file.size > POSTER_MAX_BYTES || file.buffer.length > POSTER_MAX_BYTES) {
    throw new CatalogHttpException(
      HttpStatus.PAYLOAD_TOO_LARGE,
      'FILE_TOO_LARGE',
      'Poster files must be 5 MB or smaller.',
    );
  }
  if (!posterMimeTypes.includes(file.mimetype as PosterMimeType)) {
    throw new CatalogHttpException(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      'INVALID_FILE_TYPE',
      'Posters must be JPEG, PNG, or WebP images.',
    );
  }

  const detectedMimeType = detectImageMimeType(file.buffer);
  if (!detectedMimeType || detectedMimeType !== file.mimetype) {
    throw new CatalogHttpException(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      'INVALID_FILE_CONTENT',
      'The poster content does not match its declared image type.',
    );
  }

  return {
    bytes: file.buffer,
    mimeType: detectedMimeType,
    originalName:
      file.originalname.replace(/[\\/]/g, '').slice(0, 255) || 'poster',
    checksumSha256: createHash('sha256').update(file.buffer).digest('hex'),
  };
}

function detectImageMimeType(bytes: Buffer): PosterMimeType | undefined {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return undefined;
}
