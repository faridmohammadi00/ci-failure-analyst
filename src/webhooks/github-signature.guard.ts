import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { Request } from 'express';
import { AppConfig } from '../config/configuration';

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

@Injectable()
export class GithubSignatureGuard implements CanActivate {
  private readonly logger = new Logger(GithubSignatureGuard.name);

  constructor(private readonly configService: ConfigService<AppConfig, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RawBodyRequest>();
    const signature = request.headers['x-hub-signature-256'];

    if (typeof signature !== 'string' || !signature.startsWith('sha256=')) {
      this.logger.warn('Missing or invalid X-Hub-Signature-256 header');
      throw new UnauthorizedException('Invalid webhook signature');
    }

    const secret = this.configService.get('githubWebhookSecret', { infer: true });
    const rawBody = request.rawBody;

    if (!rawBody) {
      this.logger.warn('Raw body not available for signature verification');
      throw new UnauthorizedException('Invalid webhook signature');
    }

    const expected = `sha256=${createHmac('sha256', secret)
      .update(rawBody)
      .digest('hex')}`;

    const expectedBuffer = Buffer.from(expected);
    const receivedBuffer = Buffer.from(signature);

    if (
      expectedBuffer.length !== receivedBuffer.length ||
      !timingSafeEqual(expectedBuffer, receivedBuffer)
    ) {
      this.logger.warn('Webhook signature verification failed');
      throw new UnauthorizedException('Invalid webhook signature');
    }

    return true;
  }
}
