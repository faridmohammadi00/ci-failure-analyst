import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { promises as fs } from 'fs';
import * as path from 'path';
import { AppConfig } from '../config/configuration';
import { AuditEntry } from '../common/types';

@Injectable()
export class AuditService implements OnModuleInit {
  private readonly logger = new Logger(AuditService.name);
  private auditLogPath = '';

  constructor(private readonly configService: ConfigService<AppConfig, true>) {}

  async onModuleInit(): Promise<void> {
    this.auditLogPath = this.configService.get('auditLogPath', { infer: true });
    const directory = path.dirname(this.auditLogPath);
    await fs.mkdir(directory, { recursive: true });
  }

  async log(entry: AuditEntry): Promise<void> {
    try {
      const line = `${JSON.stringify(entry)}\n`;
      await fs.appendFile(this.auditLogPath, line, 'utf-8');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to write audit log: ${message}`);
    }
  }
}
