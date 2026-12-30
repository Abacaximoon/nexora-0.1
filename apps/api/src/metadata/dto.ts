import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ENGINE_PROVIDERS,
  type EngineGrouping,
  type EnginePriority,
  type EngineProviderId,
} from '@nexora/shared';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateNested,
} from 'class-validator';
import { Optional } from '../core/pagination';
import { Trim } from '../core/validation';

const LANGUAGE = /^[a-z]{2}(-[A-Z]{2})?$/;
const GROUPINGS = ['group', 'separate'] as const;

const IsConcurrency = () =>
  ValidateBy({
    name: 'isConcurrency',
    validator: {
      validate: (value) => value === 'auto' || (Number.isInteger(value) && value >= 1 && value <= 4),
      defaultMessage: () => 'concurrency deve ser "auto" ou um número de 1 a 4',
    },
  });

class EnginePriorityDto {
  @ApiPropertyOptional({ enum: ENGINE_PROVIDERS, isArray: true })
  @Optional() @IsArray() @ArrayMaxSize(10) @IsIn(ENGINE_PROVIDERS, { each: true })
  anime?: EngineProviderId[];

  @ApiPropertyOptional({ enum: ENGINE_PROVIDERS, isArray: true })
  @Optional() @IsArray() @ArrayMaxSize(10) @IsIn(ENGINE_PROVIDERS, { each: true })
  series?: EngineProviderId[];

  @ApiPropertyOptional({ enum: ENGINE_PROVIDERS, isArray: true })
  @Optional() @IsArray() @ArrayMaxSize(10) @IsIn(ENGINE_PROVIDERS, { each: true })
  movie?: EngineProviderId[];
}

class EngineProviderDto {
  @ApiPropertyOptional() @Optional() @IsBoolean()
  enabled?: boolean;
}

class EngineProvidersDto {
  @ApiPropertyOptional() @Optional() @IsObject() @ValidateNested() @Type(() => EngineProviderDto)
  anilist?: EngineProviderDto;

  @ApiPropertyOptional() @Optional() @IsObject() @ValidateNested() @Type(() => EngineProviderDto)
  jikan?: EngineProviderDto;

  @ApiPropertyOptional() @Optional() @IsObject() @ValidateNested() @Type(() => EngineProviderDto)
  kitsu?: EngineProviderDto;

  @ApiPropertyOptional() @Optional() @IsObject() @ValidateNested() @Type(() => EngineProviderDto)
  wikidata?: EngineProviderDto;
}

export class UpdateEngineSettingsDto {
  @ApiPropertyOptional() @Optional() @IsBoolean()
  consent?: boolean;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  autoIdentify?: boolean;

  @ApiPropertyOptional() @Optional() @Matches(LANGUAGE)
  language?: string;

  @ApiPropertyOptional() @Optional() @Matches(LANGUAGE)
  fallbackLanguage?: string;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  fetchEpisodeImages?: boolean;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  generateLocalThumbnails?: boolean;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  fetchPosters?: boolean;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  fetchBanners?: boolean;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  autoUpdate?: boolean;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  preserveManual?: boolean;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  persistentCache?: boolean;

  @ApiPropertyOptional() @Optional() @IsConcurrency()
  concurrency?: number | 'auto';

  @ApiPropertyOptional({ enum: GROUPINGS }) @Optional() @IsIn(GROUPINGS)
  animeGrouping?: EngineGrouping;

  @ApiPropertyOptional() @Optional() @IsObject() @ValidateNested() @Type(() => EnginePriorityDto)
  priority?: Partial<EnginePriority>;

  @ApiPropertyOptional() @Optional() @IsObject() @ValidateNested() @Type(() => EngineProvidersDto)
  providers?: EngineProvidersDto;
}

export class EngineReprocessDto {
  @ApiPropertyOptional() @Optional() @IsUUID()
  libraryId?: string;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  refresh?: boolean;
}

export class EngineSearchQueryDto {
  @ApiPropertyOptional() @Optional() @Trim() @IsString() @MaxLength(200)
  query?: string;

  @ApiPropertyOptional() @Optional() @Type(() => Number) @IsInt() @Min(1870) @Max(2200)
  year?: number;

  @ApiPropertyOptional({ enum: ['true', 'false'] }) @Optional() @IsIn(['true', 'false'])
  ignoreYear?: 'true' | 'false';

  @ApiPropertyOptional({ enum: ENGINE_PROVIDERS }) @Optional() @IsIn(ENGINE_PROVIDERS)
  provider?: EngineProviderId;
}

export class EngineIdentifyDto {
  @ApiProperty({ enum: ENGINE_PROVIDERS }) @IsIn(ENGINE_PROVIDERS)
  provider: EngineProviderId;

  @ApiProperty() @IsString() @Matches(/^[A-Za-z0-9_-]{1,40}$/)
  externalId: string;

  @ApiPropertyOptional() @Optional() @IsInt() @Min(1870) @Max(2200)
  year?: number;

  @ApiPropertyOptional({ enum: GROUPINGS }) @Optional() @IsIn(GROUPINGS)
  grouping?: EngineGrouping;
}

export class EngineGroupingDto {
  @ApiProperty({ enum: GROUPINGS }) @IsIn(GROUPINGS)
  grouping: EngineGrouping;
}

export class EngineRestoreDto {
  @ApiProperty() @IsUUID()
  historyId: string;
}

export class DeleteEngineImageDto {
  @ApiProperty({ enum: ['poster', 'backdrop', 'still'] }) @IsIn(['poster', 'backdrop', 'still'])
  kind: 'poster' | 'backdrop' | 'still';

  @ApiPropertyOptional() @Optional() @IsUUID()
  episodeId?: string;
}

export class RegenerateThumbnailsDto {
  @ApiPropertyOptional() @Optional() @IsUUID()
  episodeId?: string;
}
