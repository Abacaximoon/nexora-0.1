import { Controller, Get, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { Optional } from '../core/pagination';
import type { AuthContext } from '../core/request';
import { ItemsQueryDto } from '../libraries/library.dto';
import { CardsService } from './cards.service';
import { HomeService } from './home.service';

export class SearchQueryDto extends ItemsQueryDto {
  @ApiPropertyOptional() @Optional() @IsUUID()
  libraryId?: string;
}

@ApiTags('discovery')
@ApiCookieAuth()
@RequirePermissions('library.view')
@Controller()
export class DiscoveryController {
  constructor(
    private readonly homeService: HomeService,
    private readonly cards: CardsService,
  ) {}

  @Get('home')
  home(@CurrentUser() auth: AuthContext) {
    return this.homeService.home(auth.user);
  }

  @Get('search')
  search(@Query() query: SearchQueryDto, @CurrentUser() auth: AuthContext) {
    return this.cards.search(query, auth.user);
  }
}
