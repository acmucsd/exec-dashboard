import { Module } from '@nestjs/common';
import { MemberController } from './member.controller';
import { MemberService } from './member.service';
import { MemberChangeService } from './member-change.service';
import { AuthModule } from '../../auth/auth.module';
import { BoardDirectoryService } from './board-directory.service';
import { PreviewConfirmationService } from '@modules/workflow/preview-confirmation.service';
import { MemberSnapshotService } from './snapshot/memberSnapshot.service';

@Module({
  imports: [AuthModule],
  controllers: [MemberController],
  providers: [
    MemberService,
    MemberChangeService,
    BoardDirectoryService,
    PreviewConfirmationService,
    MemberSnapshotService,
  ],
})
export class MemberModule {}
