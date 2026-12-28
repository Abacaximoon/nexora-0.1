import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsISO8601,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Optional } from '../core/pagination';
import { Trim } from '../core/validation';

/** Aceita null para limpar o campo. */
const Nullable = () => ValidateIf((_object, value) => value !== undefined && value !== null);

export class UpdateMediaDto {
  @ApiPropertyOptional() @Optional() @Trim() @IsString() @MinLength(1) @MaxLength(200)
  title?: string;

  @ApiPropertyOptional() @Nullable() @Trim() @IsString() @MaxLength(200)
  originalTitle?: string | null;

  @ApiPropertyOptional() @Nullable() @IsString() @MaxLength(10_000)
  overview?: string | null;

  @ApiPropertyOptional() @Nullable() @IsInt() @Min(1870) @Max(2200)
  year?: number | null;

  @ApiPropertyOptional() @Nullable() @IsString() @MaxLength(20)
  contentRating?: string | null;

  @ApiPropertyOptional() @Nullable() @IsInt() @Min(0) @Max(100_000)
  runtimeMinutes?: number | null;

  @ApiPropertyOptional({ type: [String] })
  @Optional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(60, { each: true })
  genres?: string[];

  @ApiPropertyOptional({ type: [String] })
  @Optional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(40, { each: true })
  lockedFields?: string[];
}

export class UpdateEpisodeDto {
  @ApiPropertyOptional() @Nullable() @Trim() @IsString() @MaxLength(200)
  title?: string | null;

  @ApiPropertyOptional() @Nullable() @IsString() @MaxLength(10_000)
  overview?: string | null;

  @ApiPropertyOptional() @Nullable() @IsInt() @Min(0) @Max(100_000)
  runtimeMinutes?: number | null;

  @ApiPropertyOptional() @Nullable() @IsInt() @Min(1) @Max(100_000)
  absoluteNumber?: number | null;

  @ApiPropertyOptional() @Optional() @IsInt() @Min(0) @Max(999)
  seasonNumber?: number;

  @ApiPropertyOptional() @Optional() @IsInt() @Min(1) @Max(100_000)
  episodeNumber?: number;

  @ApiPropertyOptional() @Nullable() @IsISO8601()
  airDate?: string | null;
}

export class PlaybackQueryDto {
  @ApiPropertyOptional() @Optional() @IsUUID()
  fileId?: string;
}
