import { Module } from '@nestjs/common';
import { MemberModule } from '@domain/member/member.module';
import { AuthModule } from './modules/auth/auth.module';
import { DatabaseModule } from './modules/database/database.module';

@Module({
  imports: [DatabaseModule, MemberModule, AuthModule],
})
export class AppModule {}
