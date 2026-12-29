import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';

export class TvmazeLinkDto {
  @ApiProperty() @IsInt() @Min(1) @Max(2_147_483_647)
  tvmazeId: number;
}
