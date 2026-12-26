import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { confirmationHeader, rejectPreviewQuery } from '@lib/helpers';
import { ExecGuard } from '../../auth/exec.guard';
import type { AuthenticatedRequest } from '../../auth/auth.service';
import { BoardDirectoryService } from './board-directory.service';
import { MemberChangeService } from './member-change.service';
import {
  validateMemberSnapshot,
  type MemberSnapshot,
  type MemberSnapshotRecord,
} from './snapshot/memberSnapshot';
import {
  memberSnapshotBodyPipe,
  memberSnapshotRecordBodyPipe,
} from './snapshot/memberSnapshot.pipes';

function rejectPreviewConfirmation(req: AuthenticatedRequest) {
  if (req.headers[confirmationHeader] !== undefined) {
    throw new BadRequestException(
      `${confirmationHeader} is not allowed on a preview.`,
    );
  }
}

@UseGuards(ExecGuard)
@Controller('members')
export class MemberController {
  constructor(
    private readonly changes: MemberChangeService,
    private readonly directory: BoardDirectoryService,
  ) {}

  @Get('snapshot')
  async exportSnapshot(@Res({ passthrough: true }) response: Response) {
    const { members, warnings } = await this.directory.list();
    const snapshot = {
      members: members.map(
        ({
          workspaceUserId,
          acmEmail,
          firstName,
          lastName,
          email,
          discordUsername,
          githubUsername,
          roster,
          team,
          position,
          graduationYear,
        }) => ({
          workspaceUserId,
          acmEmail,
          firstName,
          lastName,
          email,
          discordUsername,
          githubUsername,
          roster: roster ?? undefined,
          team,
          position: roster === 'retired' ? null : position,
          graduationYear,
        }),
      ),
    };
    const validation = validateMemberSnapshot(snapshot);
    if (!validation.valid) {
      throw new Error(
        `Directory export is not importable: ${validation.issues[0]?.path}: ${validation.issues[0]?.message}`,
      );
    }
    response.setHeader('X-Directory-Warning-Count', String(warnings.length));
    return snapshot;
  }

  @Post('snapshot/preview')
  previewSnapshot(
    @Req() req: AuthenticatedRequest,
    @Body(memberSnapshotBodyPipe) snapshot: MemberSnapshot,
  ) {
    rejectPreviewConfirmation(req);
    return this.changes.previewSnapshot(
      snapshot,
      req.auth.subject,
      req.auth.email,
    );
  }

  @Post('snapshot')
  importSnapshot(
    @Req() req: AuthenticatedRequest,
    @Body(memberSnapshotBodyPipe) snapshot: MemberSnapshot,
    @Headers(confirmationHeader) token?: string,
  ) {
    rejectPreviewQuery(req);
    return this.changes.applySnapshot(snapshot, req.auth.subject, token);
  }

  @Get()
  findAll() {
    return this.directory.list();
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return (await this.directory.readEditMember(id)).member;
  }

  @Post('preview')
  previewCreate(
    @Req() req: AuthenticatedRequest,
    @Body(memberSnapshotRecordBodyPipe) row: MemberSnapshotRecord,
  ) {
    rejectPreviewConfirmation(req);
    return this.changes.previewSingle(row, req.auth.subject);
  }

  @Post()
  create(
    @Req() req: AuthenticatedRequest,
    @Body(memberSnapshotRecordBodyPipe) row: MemberSnapshotRecord,
    @Headers(confirmationHeader) token?: string,
  ) {
    rejectPreviewQuery(req);
    return this.changes.applySingle(row, req.auth.subject, token);
  }

  @Post(':id/preview')
  previewUpdate(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(memberSnapshotRecordBodyPipe) row: MemberSnapshotRecord,
  ) {
    rejectPreviewConfirmation(req);
    return this.changes.previewSingle(row, req.auth.subject, id);
  }

  @Patch(':id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(memberSnapshotRecordBodyPipe) row: MemberSnapshotRecord,
    @Headers(confirmationHeader) token?: string,
  ) {
    rejectPreviewQuery(req);
    return this.changes.applySingle(row, req.auth.subject, token, id);
  }

  @Post(':id/delete/preview')
  previewRemove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    rejectPreviewConfirmation(req);
    return this.changes.previewRemove(id, req.auth.subject, req.auth.email);
  }

  @Delete(':id')
  remove(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Headers(confirmationHeader) token?: string,
  ) {
    rejectPreviewQuery(req);
    return this.changes.remove(id, req.auth.subject, token);
  }

  @Post(':id/resync/preview')
  previewResync(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    rejectPreviewConfirmation(req);
    return this.changes.previewResync(id, req.auth.subject);
  }

  @Post(':id/resync')
  resync(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Headers(confirmationHeader) token?: string,
  ) {
    rejectPreviewQuery(req);
    return this.changes.applyResync(id, req.auth.subject, token);
  }
}
