import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import * as Minio from 'minio';

@Injectable()
export class MinioService {
  private readonly logger = new Logger(MinioService.name);
  private client: Minio.Client;
  private bucket: string;

  constructor(private readonly configService: ConfigService) {
    const endPoint = this.configService.get<string>('MINIO_ENDPOINT') || 'localhost';
    const port = parseInt(this.configService.get<string>('MINIO_PORT') || '9000', 10);
    const useSSL = this.configService.get<string>('MINIO_USE_SSL') === 'true';
    const accessKey = this.configService.get<string>('MINIO_ROOT_USER') || 'minioadmin';
    const secretKey = this.configService.get<string>('MINIO_ROOT_PASSWORD') || 'minioadmin';
    const region = this.configService.get<string>('MINIO_REGION') || 'us-east-1';
    this.bucket = this.configService.get<string>('MINIO_BUCKET') || 'syncnote-assets';

    this.client = new Minio.Client({
      endPoint,
      port,
      useSSL,
      accessKey,
      secretKey,
      region,
    });
  }

  getBucket(): string {
    return this.bucket;
  }

  getClient(): Minio.Client {
    return this.client;
  }

  async getPresignedPutUrl(fileKey: string, expirySeconds: number = 600): Promise<string> {
    return this.client.presignedPutObject(this.bucket, fileKey, expirySeconds);
  }

  async getPresignedGetUrl(fileKey: string, expirySeconds: number = 600): Promise<string> {
    return this.client.presignedGetObject(this.bucket, fileKey, expirySeconds);
  }

  async inspectObject(fileKey: string): Promise<{ size: number; sha256: string } | null> {
    let stream: NodeJS.ReadableStream;
    try {
      stream = await this.client.getObject(this.bucket, fileKey);
    } catch (err) {
      const storageError = err as { code?: string; statusCode?: number };
      if (
        storageError.code === 'NotFound' ||
        storageError.code === 'NoSuchKey' ||
        storageError.statusCode === 404
      ) {
        return null;
      }
      throw err;
    }

    return new Promise((resolve, reject) => {
      const hash = createHash('sha256');
      let size = 0;
      stream.on('data', (chunk: Buffer | Uint8Array | string) => {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        hash.update(bytes);
        size += bytes.length;
      });
      stream.on('error', reject);
      stream.on('end', () => resolve({ size, sha256: hash.digest('hex') }));
    });
  }

  async copyObject(sourceKey: string, destinationKey: string): Promise<void> {
    await this.client.copyObject(
      this.bucket,
      destinationKey,
      `/${this.bucket}/${sourceKey}`,
    );
  }

  async deleteObject(fileKey: string): Promise<boolean> {
    try {
      await this.client.removeObject(this.bucket, fileKey);
      return true;
    } catch (err) {
      this.logger.warn(`Failed to delete object ${fileKey} from MinIO: ${(err as any)?.message}`);
      return false;
    }
  }

  async listObjects(prefix: string): Promise<Array<{ fileKey: string; lastModified: Date | null }>> {
    return new Promise((resolve, reject) => {
      const objects: Array<{ fileKey: string; lastModified: Date | null }> = [];
      const stream = this.client.listObjects(this.bucket, prefix, true);

      stream.on('data', (item) => {
        const fileKey = item.name || item.key;
        if (fileKey) {
          objects.push({
            fileKey,
            lastModified: item.lastModified ?? null,
          });
        }
      });
      stream.on('error', reject);
      stream.on('end', () => resolve(objects));
    });
  }

  async statObject(fileKey: string): Promise<Minio.BucketItemStat | null> {
    try {
      return await this.client.statObject(this.bucket, fileKey);
    } catch {
      return null;
    }
  }

  async statObjectStrict(fileKey: string): Promise<Minio.BucketItemStat | null> {
    try {
      return await this.client.statObject(this.bucket, fileKey);
    } catch (err) {
      const storageError = err as { code?: string; statusCode?: number };
      if (
        storageError.code === 'NotFound' ||
        storageError.code === 'NoSuchKey' ||
        storageError.statusCode === 404
      ) {
        return null;
      }
      throw err;
    }
  }
}
