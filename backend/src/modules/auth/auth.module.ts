import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { ExecGuard } from './exec.guard';
import { GoogleService } from './google.service';

@Module({
  controllers: [AuthController],
  providers: [AuthService, ExecGuard, GoogleService],
  exports: [AuthService, ExecGuard],
})
export class AuthModule {}
