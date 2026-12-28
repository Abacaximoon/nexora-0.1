import {
  CanActivate,
  Controller,
  Delete,
  ExecutionContext,
  Get,
  Head,
  HttpCode,
  Injectable,
  Options,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiHeader, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { TUS_EXTENSIONS, TUS_VERSION } from '@nexora/media';
import { IsIn } from 'class-validator';
import type { Request, Response } from 'express';
import { CurrentUser, Public, RequirePermissions } from '../auth/decorators';
import { AppError } from '../core/errors';
import { Optional, PageQueryDto } from '../core/pagination';
import type { AuthContext } from '../core/request';
import { UploadsService } from './uploads.service';

const STATUSES = ['PENDING', 'UPLOADING', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED'] as const;

export class UploadsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: STATUSES }) @Optional() @IsIn(STATUSES)
  status?: (typeof STATUSES)[number];
}

@Injectable()
class TusVersionGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const response = http.getResponse<Response>();
    response.setHeader('Tus-Resumable', TUS_VERSION);
    if (http.getRequest<Request>().headers['tus-resumable'] !== TUS_VERSION) {
      response.setHeader('Tus-Version', TUS_VERSION);
      throw new AppError(412, 'UNSUPPORTED_TUS_VERSION', 'Versão do protocolo tus não suportada.');
    }
    return true;
  }
}

@ApiTags('uploads')
@ApiCookieAuth()
@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  private discovery(response: Response): void {
    response.setHeader('Tus-Resumable', TUS_VERSION);
    response.setHeader('Tus-Version', TUS_VERSION);
    response.setHeader('Tus-Extension', TUS_EXTENSIONS);
    response.setHeader('Tus-Max-Size', this.uploads.maxBytes);
  }

  @Public()
  @Options()
  @HttpCode(204)
  options(@Res({ passthrough: true }) response: Response) {
    this.discovery(response);
  }

  @Public()
  @Options(':id')
  @HttpCode(204)
  optionsOne(@Res({ passthrough: true }) response: Response) {
    this.discovery(response);
  }

  @RequirePermissions('media.upload')
  @UseGuards(TusVersionGuard)
  @ApiHeader({ name: 'Upload-Length', required: true })
  @ApiHeader({ name: 'Upload-Metadata' })
  @Post()
  @HttpCode(201)
  async create(
    @Req() request: Request,
    @CurrentUser() auth: AuthContext,
    @Res({ passthrough: true }) response: Response,
  ) {
    const id = await this.uploads.create(request.headers, auth.user);
    response.setHeader('Location', `/api/uploads/${id}`);
    response.setHeader('Upload-Offset', 0);
  }

  // @Head precisa vir antes de @Get: o Express também casa HEAD com rotas GET.
  @RequirePermissions('media.upload')
  @Head(':id')
  async head(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() auth: AuthContext,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Tus-Resumable', TUS_VERSION);
    response.setHeader('Cache-Control', 'no-store');
    const { offset, length } = await this.uploads.head(id, auth.user);
    response.setHeader('Upload-Offset', offset);
    response.setHeader('Upload-Length', length);
  }

  @RequirePermissions('media.upload')
  @Get()
  list(@Query() query: UploadsQueryDto, @CurrentUser() auth: AuthContext) {
    return this.uploads.list(auth.user, query.page ?? 1, query.limit ?? 30, query.status);
  }

  @RequirePermissions('media.upload')
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.uploads.get(id, auth.user);
  }

  @RequirePermissions('media.upload')
  @UseGuards(TusVersionGuard)
  @ApiHeader({ name: 'Upload-Offset', required: true })
  @ApiHeader({ name: 'Content-Length', required: true, description: 'Maior que zero; chunked: 411.' })
  @Patch(':id')
  @HttpCode(204)
  async patch(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    try {
      const offset = await this.uploads.append(id, auth.user, request, response);
      response.setHeader('Upload-Offset', offset);
    } catch (error) {
      // Descarta o corpo não lido; fechar o socket aqui faria o cliente perder a resposta.
      request.resume();
      throw error;
    }
  }

  @RequirePermissions('media.upload')
  @UseGuards(TusVersionGuard)
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.uploads.terminate(id, auth.user);
  }

  @RequirePermissions('media.upload')
  @Post(':id/reprocess')
  @HttpCode(202)
  reprocess(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() auth: AuthContext) {
    return this.uploads.reprocess(id, auth.user);
  }
}
