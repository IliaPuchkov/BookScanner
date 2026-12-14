import { Body, Controller, Get, HttpCode, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@bookscanner/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { VisionService } from './vision.service';
import { SaveVisionModelsDto, TestVisionModelDto } from './dto/vision-models.dto';

@ApiTags('Admin - Vision models')
@Controller('admin/settings/vision-models')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@ApiBearerAuth()
export class VisionModelsController {
  constructor(private readonly visionService: VisionService) {}

  @Get()
  @ApiOperation({ summary: 'Модели ИИ для распознавания: выбранные, список с ценой, расход запасной за сегодня' })
  get() {
    return this.visionService.getModelsOverview();
  }

  @Put()
  @ApiOperation({ summary: 'Выбрать основную и запасную модель ИИ' })
  save(@Body() dto: SaveVisionModelsDto) {
    return this.visionService.saveModelSettings(dto);
  }

  @Get('random-book')
  @ApiOperation({ summary: 'Случайная книга с фото и распознаванием — для проверки модели' })
  randomBook() {
    return this.visionService.randomTestBook();
  }

  @Post('test')
  @HttpCode(200)
  @ApiOperation({ summary: 'Прогнать книгу (по артикулу) через модель: ответ, время, цена. Ничего не сохраняет' })
  test(@Body() dto: TestVisionModelDto) {
    return this.visionService.testModel(dto);
  }
}
