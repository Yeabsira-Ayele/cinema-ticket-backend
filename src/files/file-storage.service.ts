import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve, sep } from 'node:path';

@Injectable()
export class FileStorageService {
  private readonly driver: 'local' | 's3';
  private readonly localRoot: string;
  private readonly bucket?: string;
  private readonly s3?: S3Client;

  constructor(config: ConfigService) {
    const appEnv = config.get<string>('APP_ENV', 'development');
    const defaultDriver =
      appEnv === 'staging' || appEnv === 'production' ? 's3' : 'local';
    this.driver = config.get<'local' | 's3'>(
      'FILE_STORAGE_DRIVER',
      defaultDriver,
    );
    if (
      (appEnv === 'staging' || appEnv === 'production') &&
      this.driver !== 's3'
    ) {
      throw new Error(
        'Staging and production deployments must use private S3 object storage.',
      );
    }
    this.localRoot = resolve(
      config.get<string>('FILE_STORAGE_LOCAL_DIR', 'var/files'),
    );

    if (this.driver === 's3') {
      this.bucket = config.getOrThrow<string>('S3_BUCKET');
      const accessKeyId = config.getOrThrow<string>('S3_ACCESS_KEY_ID');
      const secretAccessKey = config.getOrThrow<string>('S3_SECRET_ACCESS_KEY');
      const endpoint = config.get<string>('S3_ENDPOINT');
      this.s3 = new S3Client({
        region: config.get<string>('S3_REGION', 'us-east-1'),
        ...(endpoint ? { endpoint } : {}),
        forcePathStyle: config.get<boolean>('S3_FORCE_PATH_STYLE', !!endpoint),
        credentials: { accessKeyId, secretAccessKey },
      });
    }
  }

  async put(key: string, bytes: Buffer, mimeType: string): Promise<void> {
    if (this.s3 && this.bucket) {
      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: bytes,
          ContentType: mimeType,
        }),
      );
      return;
    }

    const path = this.localPath(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes, { flag: 'wx' });
  }

  async get(key: string): Promise<Buffer> {
    if (this.s3 && this.bucket) {
      const result = await this.s3.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      if (!result.Body) throw new Error('Stored file has no object body.');
      return Buffer.from(await result.Body.transformToByteArray());
    }

    return readFile(this.localPath(key));
  }

  async delete(key: string): Promise<void> {
    if (this.s3 && this.bucket) {
      await this.s3.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return;
    }

    await rm(this.localPath(key), { force: true });
  }

  private localPath(key: string): string {
    const path = resolve(this.localRoot, key);
    const rootPrefix = this.localRoot.endsWith(sep)
      ? this.localRoot
      : `${this.localRoot}${sep}`;
    if (isAbsolute(key) || !path.startsWith(rootPrefix)) {
      throw new Error('Invalid local file storage key.');
    }
    return path;
  }
}
