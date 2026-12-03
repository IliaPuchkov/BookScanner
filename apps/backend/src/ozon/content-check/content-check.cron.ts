import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ContentCheckService } from './content-check.service';

@Injectable()
export class ContentCheckCron {
  private readonly logger = new Logger(ContentCheckCron.name);

  constructor(private readonly checks: ContentCheckService) {}

  // 5 minutes after the push crons (they run at :00, :10, …)
  @Cron('5-59/10 * * * *')
  async handleChecks() {
    try {
      await this.checks.runChecks();
    } catch (err) {
      this.logger.error('Content check failed', err);
    }
  }
}
