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
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../identity/auth.types';
import { RequirePermissions } from '../identity/decorators/auth.decorators';
import { BusinessScopeGuard, JwtAuthGuard, PermissionsGuard } from '../identity/guards';
import { StorageService } from './storage.service';

@Controller('attachments')
@UseGuards(JwtAuthGuard, BusinessScopeGuard, PermissionsGuard)
export class AttachmentsController {
  constructor(@Inject(StorageService) private readonly storage: StorageService) {}

  @Post()
  @RequirePermissions('commerce.catalog.write')
  @HttpCode(HttpStatus.CREATED)
  upload(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const auth = req.auth!;
    return this.storage.uploadBase64(
      auth.businessId!,
      auth.userId,
      req.correlationId ?? 'unknown',
      body,
    );
  }

  @Get()
  @RequirePermissions('commerce.catalog.read')
  list(
    @Req() req: AuthenticatedRequest,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
  ) {
    return this.storage.listByEntity(req.auth!.businessId!, entityType, entityId);
  }

  @Get(':attachmentId/content')
  @RequirePermissions('commerce.catalog.read')
  async download(
    @Req() req: AuthenticatedRequest,
    @Param('attachmentId') attachmentId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const content = await this.storage.getContent(req.auth!.businessId!, attachmentId);
    res.setHeader('Content-Type', content.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${content.fileName.replace(/"/g, '')}"`);
    return new StreamableFile(content.buffer);
  }

  @Delete(':attachmentId')
  @RequirePermissions('commerce.catalog.write')
  @HttpCode(HttpStatus.OK)
  remove(@Req() req: AuthenticatedRequest, @Param('attachmentId') attachmentId: string) {
    const auth = req.auth!;
    return this.storage.deleteAttachment(
      auth.businessId!,
      attachmentId,
      auth.userId,
      req.correlationId ?? 'unknown',
    );
  }
}
