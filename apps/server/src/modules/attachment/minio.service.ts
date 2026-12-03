import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import type { Readable } from 'stream';
import * as Minio from 'minio';

export interface VerifiedObjectInfo {
  size: number;
  sha256: string;
}

interface ParsedMinioEndpoint {
  endPoint: string;
  port: number;
  useSSL: boolean;
}

function parsePublicUrl(rawUrl: string): ParsedMinioEndpoint {
  const parsed = new URL(rawUrl);
  if (parsed.pathname && parsed.pathname !== '/') {
    throw new Error(
      'MINIO_PUBLIC_URL 不支持挂载子路径（会破坏 S3 v4 签名），请填写根源地址如 https://s3.noter.example.com',
    );
  }
  const useSSL = parsed.protocol === 'https:';
  const port = parsed.port ? parseInt(parsed.port, 10) : useSSL ? 443 : 80;
  return {
    endPoint: parsed.hostname,
    port,
    useSSL,
  };
}

@Injectable()
export class MinioService {
  private readonly logger = new Logger(MinioService.name);
  private internalClient: Minio.Client;
  private publicClient: Minio.Client;
  private bucket: string;

  constructor(private readonly configService: ConfigService) {
    const internalEndPoint =
      this.configService.get<string>('MINIO_INTERNAL_ENDPOINT')?.trim() ||
      this.configService.get<string>('MINIO_ENDPOINT')?.trim() ||
      'localhost';
    const internalPort = parseInt(
      this.configService.get<string>('MINIO_INTERNAL_PORT')?.trim() ||
        this.configService.get<string>('MINIO_PORT')?.trim() ||
        '9000',
      10,
    );
    const rawInternalSsl = this.configService.get<string>('MINIO_INTERNAL_USE_SSL');
    const internalUseSSL =
      (rawInternalSsl ?? this.configService.get<string>('MINIO_USE_SSL')) === 'true';
    const accessKey = this.configService.get<string>('MINIO_ROOT_USER') || 'minioadmin';
    const secretKey = this.configService.get<string>('MINIO_ROOT_PASSWORD') || 'minioadmin';
    const region = this.configService.get<string>('MINIO_REGION') || 'us-east-1';
    this.bucket = this.configService.get<string>('MINIO_BUCKET') || 'syncnote-assets';

    this.internalClient = new Minio.Client({
      endPoint: internalEndPoint,
      port: internalPort,
      useSSL: internalUseSSL,
      accessKey,
      secretKey,
      region,
    });

    const publicUrl = this.configService.get<string>('MINIO_PUBLIC_URL')?.trim();
    if (publicUrl) {
      const parsed = parsePublicUrl(publicUrl);
      this.publicClient = new Minio.Client({
        endPoint: parsed.endPoint,
        port: parsed.port,
        useSSL: parsed.useSSL,
        accessKey,
        secretKey,
        region,
      });
    } else {
      this.publicClient = this.internalClient;
    }
  }

  getBucket(): string {
    return this.bucket;
  }

  getClient(): Minio.Client {
    return this.internalClient;
  }

  getPublicClient(): Minio.Client {
    return this.publicClient;
  }

  async getPresignedPutUrl(fileKey: string, expirySeconds: number = 600): Promise<string> {
    return this.publicClient.presignedPutObject(this.bucket, fileKey, expirySeconds);
  }

  async getPresignedGetUrl(fileKey: string, expirySeconds: number = 600): Promise<string> {
    return this.publicClient.presignedGetObject(this.bucket, fileKey, expirySeconds);
  }

  async putObjectStream(
    fileKey: string,
    stream: Readable,
    size: number,
    contentType?: string,
  ): Promise<void> {
    const meta = contentType ? { 'Content-Type': contentType } : undefined;
    await this.internalClient.putObject(this.bucket, fileKey, stream, size, meta);
  }

  async getObjectStream(
    fileKey: string,
    offset?: number,
    length?: number,
  ): Promise<Readable> {
    if (offset !== undefined) {
      return this.internalClient.getPartialObject(
        this.bucket,
        fileKey,
        offset,
        length,
      );
    }
    return this.internalClient.getObject(this.bucket, fileKey);
  }

  async deleteObject(fileKey: string): Promise<boolean> {
    try {
      await this.internalClient.removeObject(this.bucket, fileKey);
      return true;
    } catch (err) {
      this.logger.warn(`Failed to delete object ${fileKey} from MinIO: ${(err as any)?.message}`);
      return false;
    }
  }

  async statObject(fileKey: string): Promise<Minio.BucketItemStat | null> {
    try {
      return await this.internalClient.statObject(this.bucket, fileKey);
    } catch {
      return null;
    }
  }

  /**
   * 流式读取对象内容计算真实字节大小与 SHA-256 摘要，防止客户端声明假哈希绕过完整性或去重校验。
   */
  async inspectObject(fileKey: string): Promise<VerifiedObjectInfo | null> {
    try {
      const stream = await this.internalClient.getObject(this.bucket, fileKey);
      return await new Promise<VerifiedObjectInfo>((resolve, reject) => {
        const hash = createHash('sha256');
        let size = 0;
        stream.on('data', (chunk: Buffer) => {
          size += chunk.length;
          hash.update(chunk);
        });
        stream.on('end', () => {
          resolve({ size, sha256: hash.digest('hex') });
        });
        stream.on('error', reject);
      });
    } catch {
      return null;
    }
  }
}
