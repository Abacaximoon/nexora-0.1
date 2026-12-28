import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  LIBRARY_LAYOUTS,
  LIBRARY_TYPES,
  MEDIA_TYPES,
  type LibraryLayout,
  type LibraryType,
  type MediaType,
} from '@nexora/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Trim } from '../core/validation';

/** Diferente de IsOptional, não aceita null. */
const Optional = () => ValidateIf((_object, value) => value !== undefined);

export class LibraryFields {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64)
  icon?: string | null;

  @ApiPropertyOptional({ enum: LIBRARY_LAYOUTS }) @Optional() @IsIn(LIBRARY_LAYOUTS)
  layout?: LibraryLayout;

  @ApiPropertyOptional({ example: '2:3' }) @Optional() @Matches(/^\d{1,2}:\d{1,2}$/)
  coverAspect?: string;

  @ApiPropertyOptional() @Optional() @IsString() @MaxLength(16)
  metadataLanguage?: string;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  autoOrganize?: boolean;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  watchEnabled?: boolean;

  @ApiPropertyOptional({ type: [String] })
  @Optional() @IsArray() @ArrayMaxSize(100) @IsUUID(undefined, { each: true })
  roleIds?: string[];
}

export class LibraryFolderInput {
  @ApiProperty() @IsUUID()
  storageLocationId: string;

  @ApiPropertyOptional() @Optional() @IsString() @MaxLength(1024)
  path?: string;
}

export class CreateLibraryDto extends LibraryFields {
  @ApiProperty() @Trim() @IsString() @MinLength(1) @MaxLength(80)
  name: string;

  @ApiProperty({ enum: LIBRARY_TYPES }) @IsIn(LIBRARY_TYPES)
  type: LibraryType;

  @ApiPropertyOptional({ type: [LibraryFolderInput] })
  @Optional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => LibraryFolderInput)
  folders?: LibraryFolderInput[];
}

export class UpdateLibraryDto extends LibraryFields {
  @ApiPropertyOptional() @Optional() @Trim() @IsString() @MinLength(1) @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ enum: LIBRARY_TYPES }) @Optional() @IsIn(LIBRARY_TYPES)
  type?: LibraryType;

  @ApiPropertyOptional({ type: [LibraryFolderInput] })
  @Optional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => LibraryFolderInput)
  folders?: LibraryFolderInput[];
}

class MediaSelectionDto {
  @ApiProperty({ type: [String], maxItems: 500 })
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @ArrayUnique() @IsUUID(undefined, { each: true })
  mediaItemIds: string[];
}

export class MoveMediaDto extends MediaSelectionDto {
  @ApiProperty() @IsUUID()
  libraryId: string;
}

export class BatchMetadataDto extends MediaSelectionDto {
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsInt() @Min(1870) @Max(2200)
  year?: number | null;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsString() @MaxLength(20)
  contentRating?: string | null;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsString() @MaxLength(10_000)
  overview?: string | null;
}

export class RemoveLibraryQueryDto {
  @ApiPropertyOptional({ description: 'Biblioteca que recebe as obras antes da exclusão.' })
  @Optional() @IsUUID()
  transferTo?: string;
}

/** "recent" equivale a -createdAt. */
export const ITEM_SORTS = ['recent', 'title', '-title', 'year', '-year', 'createdAt', '-createdAt'] as const;

export class ItemsQueryDto {
  @ApiPropertyOptional() @Transform(({ value }) => (value === undefined ? undefined : Number(value))) @Optional() @IsInt() @Min(1) @Max(100_000)
  page?: number;

  @ApiPropertyOptional() @Transform(({ value }) => (value === undefined ? undefined : Number(value))) @Optional() @IsInt() @Min(1) @Max(100)
  limit?: number;

  @ApiPropertyOptional() @Optional() @IsString() @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({ enum: ITEM_SORTS }) @Optional() @IsIn(ITEM_SORTS)
  sort?: (typeof ITEM_SORTS)[number];

  @ApiPropertyOptional({ enum: MEDIA_TYPES }) @Optional() @IsIn(MEDIA_TYPES)
  type?: MediaType;

  @ApiPropertyOptional() @Optional() @IsString() @MaxLength(60)
  genre?: string;

  @ApiPropertyOptional() @Transform(({ value }) => (value === undefined ? undefined : Number(value))) @Optional() @IsInt() @Min(1870) @Max(2200)
  year?: number;

  @ApiPropertyOptional({ enum: ['true', 'false'] }) @Optional() @IsIn(['true', 'false'])
  watched?: 'true' | 'false';
}
