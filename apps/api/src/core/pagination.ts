import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, Max, Min, ValidateIf } from 'class-validator';

export const Optional = () => ValidateIf((_object, value) => value !== undefined);

export class PageQueryDto {
  @ApiPropertyOptional() @Transform(({ value }) => (value === undefined ? undefined : Number(value))) @Optional() @IsInt() @Min(1) @Max(100_000)
  page?: number;

  @ApiPropertyOptional() @Transform(({ value }) => (value === undefined ? undefined : Number(value))) @Optional() @IsInt() @Min(1) @Max(100)
  limit?: number;
}
