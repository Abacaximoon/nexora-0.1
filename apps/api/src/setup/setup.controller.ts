import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { SetupSkipResponse } from '@nexora/shared';
import type { Request, Response } from 'express';
import { Public } from '../auth/decorators';
import { RateLimiter } from '../auth/rate-limit';
import { SessionService } from '../auth/session.service';
import { AppError } from '../core/errors';
import { clientMeta } from '../core/request';
import { SetupDto } from './setup.dto';
import { SetupService } from './setup.service';

const SETUP_CODE_HEADER = 'x-setup-code';

@ApiTags('setup')
@Controller('setup')
export class SetupController {
  private readonly limiter = new RateLimiter(20, 10 * 60_000);

  constructor(
    private readonly setup: SetupService,
    private readonly sessions: SessionService,
  ) {}

  @Public()
  @Get('status')
  status() {
    return this.setup.status();
  }

  @Public()
  @ApiHeader({ name: SETUP_CODE_HEADER, required: false, description: 'Exigido quando codeRequired é true.' })
  @Post()
  async run(
    @Body() body: SetupDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.limit(request);
    this.setup.assertCode(request.headers[SETUP_CODE_HEADER]);
    const { user, token, expiresAt } = await this.setup.run(body, clientMeta(request));
    this.sessions.setCookie(response, token, expiresAt);
    return { user };
  }

  /** Confere o código antes de a pessoa preencher o assistente. */
  @Public()
  @ApiHeader({ name: SETUP_CODE_HEADER, required: true })
  @Post('code')
  @HttpCode(204)
  checkCode(@Req() request: Request) {
    this.limit(request);
    this.setup.assertCode(request.headers[SETUP_CODE_HEADER]);
  }

  /** Só em modo de teste (403 caso contrário). A senha é entregue apenas nesta resposta. */
  @Public()
  @Post('skip')
  async skip(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SetupSkipResponse> {
    this.limit(request);
    this.setup.assertCode(request.headers[SETUP_CODE_HEADER]);
    const { user, credentials, token, expiresAt } = await this.setup.skip(clientMeta(request));
    this.sessions.setCookie(response, token, expiresAt);
    return { user, credentials };
  }

  private limit(request: Request): void {
    if (!this.limiter.hit(request.ip ?? 'unknown')) {
      throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Muitas tentativas. Aguarde alguns minutos.');
    }
  }
}
