import { Controller, DefaultValuePipe, Get, ParseIntPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@bookscanner/shared';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { ContentCheckService } from './content-check.service';
import { CONTENT_KINDS, ContentKind } from './content-check';

@ApiTags('Ozon content checks')
@Controller('ozon/content-errors')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@ApiBearerAuth()
export class ContentCheckController {
  constructor(private readonly checks: ContentCheckService) {}

  @Get()
  @ApiOperation({
    summary: 'Карточки, где доп. фото, Rich-контент или видеообложка не применились на Ozon, с причиной',
  })
  @ApiQuery({ name: 'kind', required: false, enum: Object.keys(CONTENT_KINDS) })
  list(
    @Query('kind') kind?: string,
    @Query('limit', new DefaultValuePipe(100), ParseIntPipe) limit = 100,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset = 0,
  ) {
    const k = kind && kind in CONTENT_KINDS ? (kind as ContentKind) : undefined;
    return this.checks.listErrors(k, Math.min(Math.max(limit, 1), 500), Math.max(offset, 0));
  }
}
