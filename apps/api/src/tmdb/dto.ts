import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { TmdbMediaKind } from '@nexora/shared';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { Optional } from '../core/pagination';
import { Trim } from '../core/validation';

export class TmdbSettingsDto {
  @ApiPropertyOptional() @Optional() @IsBoolean()
  consent?: boolean;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  autoEnrich?: boolean;
}

export class TmdbCredentialDto {
  @ApiProperty({ writeOnly: true }) @IsString() @MaxLength(2100)
  credential: string;
}

export class TmdbReprocessDto {
  @ApiPropertyOptional() @Optional() @IsUUID()
  libraryId?: string;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  refresh?: boolean;
}

export class TmdbSearchQueryDto {
  @ApiPropertyOptional() @Optional() @Trim() @IsString() @MaxLength(200)
  query?: string;

  @ApiPropertyOptional() @Optional() @Type(() => Number) @IsInt() @Min(1870) @Max(2200)
  year?: number;

  /** Busca sem filtro de ano, para quando o ano da obra está errado. */
  @ApiPropertyOptional({ enum: ['true', 'false'] }) @Optional() @IsIn(['true', 'false'])
  ignoreYear?: 'true' | 'false';
}

export class TmdbLinkDto {
  @ApiProperty() @IsInt() @Min(1) @Max(2_147_483_647)
  tmdbId: number;

  @ApiProperty({ enum: ['movie', 'tv'] }) @IsIn(['movie', 'tv'])
  mediaType: TmdbMediaKind;
}
