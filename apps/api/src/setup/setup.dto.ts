import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { UI_VARIANTS, type UiVariant } from '@nexora/shared';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsEmail,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Trim } from '../core/validation';
import { CreateLibraryDto } from '../libraries/library.dto';
import { StorageLocationInput } from '../storage/storage.controller';

const Optional = () => ValidateIf((_object, value) => value !== undefined && value !== null);

export class SetupAdminDto {
  @ApiProperty() @Trim() @IsString() @MinLength(1) @MaxLength(80)
  name: string;

  @ApiProperty() @Trim() @IsEmail() @MaxLength(254)
  email: string;

  @ApiProperty() @IsString() @MaxLength(128)
  password: string;
}

export class SetupLibraryDto extends OmitType(CreateLibraryDto, ['folders'] as const) {
  @ApiPropertyOptional() @Optional() @IsString() @MaxLength(1024)
  storageLocationPath?: string;

  @ApiPropertyOptional() @Optional() @IsString() @MaxLength(1024)
  folderPath?: string;
}

export class SetupTranscodeDto {
  @ApiProperty() @IsBoolean()
  enabled: boolean;

  @ApiProperty() @IsIn(['none', 'auto', 'vaapi', 'nvenc', 'qsv'])
  hardwareAcceleration: string;

  @ApiProperty() @IsInt() @Min(1) @Max(32)
  maxConcurrent: number;
}

export class SetupAppearanceDto {
  @ApiPropertyOptional() @Optional() @Matches(/^#[0-9a-fA-F]{6}$/)
  accentColor?: string;
}

export class SetupDto {
  @ApiProperty() @Matches(/^[a-z]{2}(-[A-Z]{2})?$/)
  language: string;

  @ApiProperty() @Trim() @IsString() @MinLength(1) @MaxLength(60)
  serverName: string;

  @ApiProperty({ type: SetupAdminDto }) @IsDefined() @IsObject() @ValidateNested() @Type(() => SetupAdminDto)
  admin: SetupAdminDto;

  @ApiPropertyOptional({ type: [StorageLocationInput] })
  @Optional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => StorageLocationInput)
  storageLocations?: StorageLocationInput[];

  @ApiPropertyOptional({ type: [SetupLibraryDto] })
  @Optional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => SetupLibraryDto)
  libraries?: SetupLibraryDto[];

  @ApiPropertyOptional({ type: SetupTranscodeDto })
  @Optional() @IsObject() @ValidateNested() @Type(() => SetupTranscodeDto)
  transcode?: SetupTranscodeDto;

  @ApiPropertyOptional({ type: SetupAppearanceDto })
  @Optional() @IsObject() @ValidateNested() @Type(() => SetupAppearanceDto)
  appearance?: SetupAppearanceDto;

  /** Autoriza o motor de metadados sem chave e a identificação automática. */
  @ApiPropertyOptional() @Optional() @IsBoolean()
  metadataConsent?: boolean;

  /** Interface padrão do servidor. */
  @ApiPropertyOptional({ enum: UI_VARIANTS }) @Optional() @IsIn(UI_VARIANTS)
  uiVariant?: UiVariant;
}
