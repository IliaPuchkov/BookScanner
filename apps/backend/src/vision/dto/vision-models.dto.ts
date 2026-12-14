import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Max, MaxLength, Min } from 'class-validator';

export class SaveVisionModelsDto {
  @ApiProperty({ example: 'google/gemini-2.5-flash-lite' })
  @IsString()
  @MaxLength(200)
  primary: string;

  @ApiProperty({ example: 'openai/gpt-6-luna', description: '"" — без запасной модели' })
  @IsString()
  @MaxLength(200)
  fallback: string;

  @ApiProperty({ example: 100, description: 'Ответов запасной модели в сутки, 0 — не использовать' })
  @IsInt()
  @Min(0)
  @Max(100_000)
  fallbackDailyLimit: number;
}
