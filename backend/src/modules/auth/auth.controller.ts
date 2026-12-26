import {
  Controller,
  Get,
  Header,
  HttpCode,
  InternalServerErrorException,
  Post,
  Query,
  Redirect,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';

const googleAuthorizationEndpoint = new URL(
  'https://accounts.google.com/o/oauth2/v2/auth',
);

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Get('auth/login')
  @Header('Cache-Control', 'no-store')
  @Redirect()
  async login(@Req() req: Request) {
    const authorizationUrl = await this.auth.login(req);
    let url: URL;
    try {
      url = new URL(authorizationUrl);
    } catch {
      throw new InternalServerErrorException(
        'Unexpected Google authorization URL',
      );
    }
    if (
      url.origin !== googleAuthorizationEndpoint.origin ||
      url.pathname !== googleAuthorizationEndpoint.pathname
    ) {
      throw new InternalServerErrorException(
        'Unexpected Google authorization URL',
      );
    }
    return {
      url: `${googleAuthorizationEndpoint.href}?${url.searchParams.toString()}`,
    };
  }

  @Get('auth/callback')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Redirect('/')
  async callback(
    @Req() req: Request,
    @Query('state') state: unknown,
    @Query('code') code: unknown,
  ) {
    await this.auth.callback(req, state, code);
  }

  @Get('whoami')
  async whoami(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.set('Cache-Control', 'no-store');
    const session = this.auth.session(req);
    const isExec = await this.auth.isExec(session);
    return {
      subject: session.subject,
      email: session.email,
      name: session.name,
      picture: session.picture,
      isExec,
      csrfToken: session.csrfToken,
    };
  }

  @Post('auth/logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.set('Cache-Control', 'no-store');
    await this.auth.logout(req, res);
  }
}
