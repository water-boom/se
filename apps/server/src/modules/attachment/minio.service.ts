import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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

  async deleteObject(fileKey: string): Promise<boolean> {
    try {
      await this.client.removeObject(this.bucket, fileKey);
      return true;
    } catch (err) {
      this.logger.warn(`Failed to delete object ${fileKey} from MinIO: ${(err as any)?.message}`);
      return false;
    }
  }

  async statObject(fileKey: string): Promise<Minio.BucketItemStat | null> {
    try {
      return await this.client.statObject(this.bucket, fileKey);
    } catch {
      return null;
    }
  }
}
