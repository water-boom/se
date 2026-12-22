import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Meilisearch, Index } from 'meilisearch';

export interface DocumentSearchRecord {
  id: string; // Meilisearch primary key (docId)
  docId: string;
  workspaceId: string;
  title: string;
  contentMd: string;
  isDeleted: boolean;
  isRestricted: boolean;
  allowedUserIds: string[];
  tagIds: string[];
  tagNames?: string[];
  isLocked: boolean;
  createdBy: string;
  updatedAt: string;
  updatedAtTs: number;
}

@Injectable()
export class MeiliSearchService implements OnModuleInit {
  private readonly logger = new Logger(MeiliSearchService.name);
  private client: Meilisearch;
  private readonly indexName = 'documents';
  private settingsReady = false;
  private settingsInFlight: Promise<void> | null = null;

  constructor(private readonly configService: ConfigService) {
    const host =
      this.configService.get<string>('MEILI_HOST') || 'http://localhost:7700';
    const apiKey =
      this.configService.get<string>('MEILI_MASTER_KEY') ||
      'syncnote_meili_master_key';

    this.client = new Meilisearch({
      host,
      apiKey,
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.initIndexSettings();
      this.logger.log('Meilisearch [documents] index configured successfully.');
    } catch (err) {
      this.logger.warn(
        `Failed to initialize Meilisearch settings (server might be offline or starting): ${(err as any)?.message}`,
      );
    }
  }

  public async initIndexSettings(): Promise<void> {
    const index = this.getIndex();
    if (typeof (index as any)?.updateSettings === 'function') {
      await index.updateSettings({
        searchableAttributes: ['title', 'contentMd', 'tagNames'],
        filterableAttributes: [
          'workspaceId',
          'isDeleted',
          'isRestricted',
          'allowedUserIds',
          'tagIds',
          'isLocked',
          'createdBy',
          'updatedAtTs',
        ],
        sortableAttributes: ['updatedAtTs'],
      });
    }
    this.settingsReady = true;
  }

  private async ensureIndexSettings(): Promise<void> {
    if (this.settingsReady) return;
    if (!this.settingsInFlight) {
      this.settingsInFlight = this.initIndexSettings()
        .catch(() => {})
        .finally(() => {
          this.settingsInFlight = null;
        });
    }
    await this.settingsInFlight;
  }

  public getClient(): Meilisearch {
    return this.client;
  }

  public setClient(customClient: any): void {
    this.client = customClient;
    this.settingsReady = false;
  }

  public getIndex(name: string = this.indexName): Index {
    return this.client.index(name);
  }

  public async addOrUpdateDocuments(
    docs: DocumentSearchRecord[],
  ): Promise<any> {
    if (!docs || docs.length === 0) return;
    await this.ensureIndexSettings();
    const index = this.getIndex();
    return index.addDocuments(docs, { primaryKey: 'id' });
  }

  public async deleteDocument(docId: string): Promise<any> {
    const index = this.getIndex();
    return index.deleteDocument(docId);
  }

  public async deleteDocuments(docIds: string[]): Promise<any> {
    if (!docIds || docIds.length === 0) return;
    const index = this.getIndex();
    return index.deleteDocuments(docIds);
  }

  public async search(
    query: string,
    searchParams?: any,
  ): Promise<{ hits: any[] }> {
    await this.ensureIndexSettings();
    const index = this.getIndex();
    const mergedParams = {
      attributesToHighlight: ['title', 'contentMd'],
      highlightPreTag: '<em>',
      highlightPostTag: '</em>',
      ...searchParams,
    };
    return index.search(query, mergedParams);
  }
}
