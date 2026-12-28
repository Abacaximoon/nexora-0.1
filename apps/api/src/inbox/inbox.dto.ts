import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Optional, PageQueryDto } from '../core/pagination';
import { Trim } from '../core/validation';

export const INBOX_STATUSES = ['NEW', 'MATCHED', 'NEEDS_REVIEW', 'IMPORTED', 'IGNORED'] as const;
const TYPES = ['MOVIE', 'SERIES'] as const;

export class InboxQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: INBOX_STATUSES }) @Optional() @IsIn(INBOX_STATUSES)
  status?: (typeof INBOX_STATUSES)[number];

  @ApiPropertyOptional() @Optional() @IsUUID()
  libraryId?: string;
}

export class SuggestionDto {
  @ApiPropertyOptional({ enum: TYPES }) @Optional() @IsIn(TYPES)
  type?: (typeof TYPES)[number];

  @ApiPropertyOptional() @Optional() @Trim() @IsString() @MinLength(1) @MaxLength(200)
  title?: string;

  @ApiPropertyOptional() @Optional() @Trim() @IsString() @MaxLength(200)
  originalTitle?: string;

  @ApiPropertyOptional() @Optional() @IsInt() @Min(1870) @Max(2200)
  year?: number;

  @ApiPropertyOptional() @Optional() @IsString() @MaxLength(5000)
  overview?: string;

  @ApiPropertyOptional() @Optional() @IsInt() @Min(0) @Max(999)
  seasonNumber?: number;

  @ApiPropertyOptional() @Optional() @IsInt() @Min(1) @Max(100_000)
  episodeNumber?: number;

  @ApiPropertyOptional() @Optional() @IsInt() @Min(1) @Max(100_000)
  absoluteNumber?: number;

  @ApiPropertyOptional() @Optional() @IsUUID()
  libraryId?: string;
}

export class UpdateInboxDto {
  @ApiProperty({ type: SuggestionDto }) @IsDefined() @IsObject() @ValidateNested() @Type(() => SuggestionDto)
  suggestion: SuggestionDto;
}

export class CommitInboxDto extends SuggestionDto {
  @ApiProperty() @IsUUID()
  declare libraryId: string;

  @ApiProperty() @Trim() @IsString() @MinLength(1) @MaxLength(200)
  declare title: string;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  organize?: boolean;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  keepOriginalName?: boolean;

  @ApiPropertyOptional() @Optional() @Trim() @IsString() @MaxLength(60)
  versionLabel?: string;
}
