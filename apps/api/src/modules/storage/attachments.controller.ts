import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ATTACHMENT_MIME_TYPES, MAX_ATTACHMENT_BYTES } from '@vyavora/contracts';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../identity/auth.types';
import { BusinessScopeGuard, JwtAuthGuard } from '../identity/guards';
import { contentDisposition } from './file-type';
import { StorageService, type FileCaller } from './storage.service';

const callerOf = (req: AuthenticatedRequest): FileCaller => ({
  businessId: req.auth!.businessId!,
  actorId: req.auth!.userId,
  permissions: req.auth!.permissions ?? [],
  correlationId: req.correlationId ?? 'unknown',
});

/** Which permission is needed depends on the document, so StorageService checks it. */
@Controller('attachments')
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
export class AttachmentsController {
  constructor(@Inject(StorageService) private readonly storage: StorageService) {}

  /** Takes a multipart `file`, or a small file as base64 in JSON. */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  // The parser refuses a file that reaches its limit, so the limit is one byte past the largest allowed.
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_ATTACHMENT_BYTES + 1, files: 1, fields: 5, fieldSize: 1024 } }))
  upload(
    @Req() req: AuthenticatedRequest,
    @Body() body: unknown,
    @UploadedFile() file?: { originalname: string; buffer: Buffer },
  ) {
    if (!file) return this.storage.uploadBase64(callerOf(req), body);
    // Multipart names arrive as bytes read one by one; Hindi names need them read as UTF-8.
    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    return this.storage.uploadFile(callerOf(req), body, { fileName, bytes: file.buffer });
  }

  @Get()
  list(
    @Req() req: AuthenticatedRequest,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
  ) {
    return this.storage.listByEntity(callerOf(req), entityType, entityId);
  }

  @Get(':attachmentId/content')
  async download(
    @Req() req: AuthenticatedRequest,
    @Param('attachmentId') attachmentId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { buffer, fileName, mimeType } = await this.storage.getContent(callerOf(req), attachmentId);
    // Files from before types were checked are only ever downloaded, never opened as a page.
    const known = (ATTACHMENT_MIME_TYPES as readonly string[]).includes(mimeType);
    res.setHeader('Content-Type', known ? mimeType : 'application/octet-stream');
    res.setHeader('Content-Disposition', contentDisposition(fileName, known ? 'inline' : 'attachment'));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(buffer);
  }

  @Delete(':attachmentId')
  @HttpCode(HttpStatus.OK)
  remove(@Req() req: AuthenticatedRequest, @Param('attachmentId') attachmentId: string) {
    return this.storage.remove(callerOf(req), attachmentId);
  }

  @Post(':attachmentId/restore')
  @HttpCode(HttpStatus.OK)
  restore(@Req() req: AuthenticatedRequest, @Param('attachmentId') attachmentId: string) {
    return this.storage.restore(callerOf(req), attachmentId);
  }
}
