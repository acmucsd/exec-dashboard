import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService, type AuthenticatedRequest } from './auth.service';

@Injectable()
export class ExecGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    http.getResponse<Response>().setHeader('Cache-Control', 'no-store');

    const req = http.getRequest<Request>();
    const session = this.auth.authenticate(req);

    if (!(await this.auth.isExec(session))) {
      throw new ForbiddenException();
    }

    (req as AuthenticatedRequest).auth = {
      subject: session.subject,
      email: session.email,
    };
    return true;
  }
}
