import { Body, Controller, Get, Injectable, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import type { Prisma } from '@nexora/database';
import { ADMINISTRATOR_ROLE, PERMISSION_CODES, type SessionUser } from '@nexora/shared';
import { ArrayUnique, IsArray, IsIn, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';
import type { Request } from 'express';
import { CurrentUser, RequireAnyPermission, RequirePermissions } from '../auth/decorators';
import { AuditService } from '../core/audit.service';
import { conflict, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import type { AuthContext } from '../core/request';
import { Trim } from '../core/validation';
import { syncSystemAccess } from '../libraries/system-library';
import { assertWithinActor } from './access-rules';

const Optional = () => ValidateIf((_object, value) => value !== undefined);

export class CreateRoleDto {
  @ApiProperty() @Trim() @IsString() @MinLength(1) @MaxLength(60)
  name: string;

  @ApiPropertyOptional() @Optional() @IsString() @MaxLength(300)
  description?: string;

  @ApiProperty({ type: [String] }) @IsArray() @ArrayUnique() @IsIn(PERMISSION_CODES, { each: true })
  permissions: string[];
}

export class UpdateRoleDto {
  @ApiPropertyOptional() @Optional() @Trim() @IsString() @MinLength(1) @MaxLength(60)
  name?: string;

  @ApiPropertyOptional() @Optional() @IsString() @MaxLength(300)
  description?: string;

  @ApiPropertyOptional({ type: [String] })
  @Optional() @IsArray() @ArrayUnique() @IsIn(PERMISSION_CODES, { each: true })
  permissions?: string[];
}

const PERMISSION_GROUPS: Record<string, string> = {
  admin: 'Administração',
  settings: 'Administração',
  logs: 'Administração',
  backup: 'Administração',
  library: 'Bibliotecas',
  storage: 'Armazenamento',
  media: 'Mídia',
  playback: 'Reprodução',
  room: 'Reprodução',
  user: 'Usuários',
  role: 'Usuários',
  session: 'Usuários',
};

const roleInclude = {
  permissions: { include: { permission: true } },
  _count: { select: { users: true } },
} satisfies Prisma.RoleInclude;

const toRoleDto = (role: Prisma.RoleGetPayload<{ include: typeof roleInclude }>) => ({
  id: role.id,
  name: role.name,
  description: role.description,
  isSystem: role.isSystem,
  permissions: role.permissions.map((entry) => entry.permission.code).sort(),
  userCount: role._count.users,
});

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const roles = await this.prisma.role.findMany({ include: roleInclude, orderBy: { name: 'asc' } });
    return roles.map(toRoleDto);
  }

  async permissions() {
    const rows = await this.prisma.permission.findMany({
      select: { code: true, description: true },
      orderBy: { code: 'asc' },
    });
    return rows.map((row) => ({ ...row, group: PERMISSION_GROUPS[row.code.split('.')[0]!] ?? 'Outros' }));
  }

  private async permissionRows(codes: string[]) {
    const rows = await this.prisma.permission.findMany({ where: { code: { in: codes } } });
    return rows.map((row) => ({ permissionId: row.id }));
  }

  private async assertNameFree(name: string, exceptId?: string) {
    const existing = await this.prisma.role.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
    });
    if (existing && existing.id !== exceptId) throw conflict('ROLE_EXISTS', 'Já existe um papel com esse nome.');
  }

  async create(input: CreateRoleDto, actor: SessionUser, ip?: string) {
    assertWithinActor(actor, input.permissions);
    await this.assertNameFree(input.name);
    const role = await this.prisma.role.create({
      data: {
        name: input.name,
        description: input.description,
        permissions: { create: await this.permissionRows(input.permissions) },
      },
      include: roleInclude,
    });
    await syncSystemAccess(this.prisma, role.id, false, input.permissions.includes('media.upload'));
    await this.audit.record({
      action: 'role.created',
      userId: actor.id,
      ip,
      targetType: 'Role',
      targetId: role.id,
      details: { permissions: input.permissions },
    });
    return toRoleDto(role);
  }

  async update(id: string, input: UpdateRoleDto, actor: SessionUser, ip?: string) {
    const current = await this.prisma.role.findUnique({ where: { id }, include: roleInclude });
    if (!current) throw notFound('Papel não encontrado.');
    if (current.name === ADMINISTRATOR_ROLE) {
      throw conflict('ROLE_PROTECTED', 'O papel Administrator não pode ser alterado.');
    }
    if (current.isSystem && input.name !== undefined && input.name !== current.name) {
      throw conflict('ROLE_PROTECTED', 'Papéis do sistema não podem ser renomeados.');
    }
    assertWithinActor(actor, toRoleDto(current).permissions);
    if (input.permissions) assertWithinActor(actor, input.permissions);
    if (input.name) await this.assertNameFree(input.name, id);

    const role = await this.prisma.role.update({
      where: { id },
      data: {
        name: input.name,
        description: input.description,
        ...(input.permissions
          ? { permissions: { deleteMany: {}, create: await this.permissionRows(input.permissions) } }
          : {}),
      },
      include: roleInclude,
    });
    const uploads = (dto: { permissions: string[] }) => dto.permissions.includes('media.upload');
    await syncSystemAccess(this.prisma, id, uploads(toRoleDto(current)), uploads(toRoleDto(role)));
    await this.audit.record({
      action: 'role.updated',
      userId: actor.id,
      ip,
      targetType: 'Role',
      targetId: id,
      details: { permissions: toRoleDto(role).permissions },
    });
    return toRoleDto(role);
  }
}

@ApiTags('admin')
@ApiCookieAuth()
@Controller('admin')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @RequireAnyPermission('role.manage', 'user.manage', 'library.manage')
  @Get('roles')
  list() {
    return this.roles.list();
  }

  @RequirePermissions('role.manage')
  @Get('permissions')
  permissions() {
    return this.roles.permissions();
  }

  @RequirePermissions('role.manage')
  @Post('roles')
  create(@Body() body: CreateRoleDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.roles.create(body, auth.user, request.ip);
  }

  @RequirePermissions('role.manage')
  @Patch('roles/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateRoleDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.roles.update(id, body, auth.user, request.ip);
  }
}
