import { Body, Controller, Get, Injectable, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import type { Prisma } from '@nexora/database';
import { ADMINISTRATOR_ROLE, type SessionUser } from '@nexora/shared';
import { IsBoolean, IsEmail, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';
import type { Request } from 'express';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { assertStrongPassword, hashPassword } from '../auth/password';
import { AuditService } from '../core/audit.service';
import { badRequest, conflict, forbidden, notFound } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import type { AuthContext } from '../core/request';
import { Trim } from '../core/validation';
import { assertWithinActor, lockAdministrators } from './access-rules';

const Optional = () => ValidateIf((_object, value) => value !== undefined);

export class CreateUserDto {
  @ApiProperty() @Trim() @IsString() @MinLength(1) @MaxLength(80)
  name: string;

  @ApiProperty() @Trim() @IsEmail() @MaxLength(254)
  email: string;

  @ApiProperty() @IsString() @MaxLength(128)
  password: string;

  @ApiProperty() @IsUUID()
  roleId: string;
}

export class UpdateUserDto {
  @ApiPropertyOptional() @Optional() @Trim() @IsString() @MinLength(1) @MaxLength(80)
  name?: string;

  @ApiPropertyOptional() @Optional() @Trim() @IsEmail() @MaxLength(254)
  email?: string;

  @ApiPropertyOptional() @Optional() @IsString() @MaxLength(128)
  password?: string;

  @ApiPropertyOptional() @Optional() @IsUUID()
  roleId?: string;

  @ApiPropertyOptional() @Optional() @IsBoolean()
  isActive?: boolean;
}

const userSelect = {
  id: true,
  name: true,
  email: true,
  isActive: true,
  roleId: true,
  lastLoginAt: true,
  lockedUntil: true,
  createdAt: true,
  role: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;

const roleWithCodes = { permissions: { include: { permission: true } } } satisfies Prisma.RoleInclude;

/** Contas e o papel Administrator só podem ser geridos por outro administrador. */
function assertMayManage(actor: SessionUser, roleName: string): void {
  if (roleName === ADMINISTRATOR_ROLE && actor.role.name !== ADMINISTRATOR_ROLE) {
    throw forbidden('Apenas administradores podem gerenciar administradores.');
  }
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list() {
    return this.prisma.user.findMany({ select: userSelect, orderBy: { name: 'asc' } });
  }

  private async assignableRole(db: Prisma.TransactionClient, roleId: string, actor: SessionUser) {
    const role = await db.role.findUnique({ where: { id: roleId }, include: roleWithCodes });
    if (!role) throw badRequest('ROLE_NOT_FOUND', 'Papel inexistente.');
    assertMayManage(actor, role.name);
    assertWithinActor(actor, role.permissions.map((entry) => entry.permission.code));
    return role;
  }

  async create(input: CreateUserDto, actor: SessionUser, ip?: string) {
    assertStrongPassword(input.password);
    await this.assignableRole(this.prisma, input.roleId, actor);
    const email = input.email.toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw conflict('EMAIL_IN_USE', 'Este e-mail já está em uso.');
    }
    const user = await this.prisma.user.create({
      data: {
        name: input.name,
        email,
        passwordHash: await hashPassword(input.password),
        roleId: input.roleId,
        preference: { create: {} },
      },
      select: userSelect,
    });
    await this.audit.record({ action: 'user.created', userId: actor.id, ip, targetType: 'User', targetId: user.id });
    return user;
  }

  async update(id: string, input: UpdateUserDto, auth: AuthContext, ip?: string) {
    const actor = auth.user;
    if (input.password !== undefined) assertStrongPassword(input.password);
    if (id === actor.id && input.isActive === false) {
      throw conflict('CANNOT_DEACTIVATE_SELF', 'Você não pode desativar a própria conta.');
    }
    const passwordHash = input.password === undefined ? undefined : await hashPassword(input.password);
    const email = input.email?.toLowerCase();

    const user = await this.prisma.$transaction(async (tx) => {
      await lockAdministrators(tx);
      const target = await tx.user.findUnique({ where: { id }, include: { role: { include: roleWithCodes } } });
      if (!target) throw notFound('Usuário não encontrado.');
      assertMayManage(actor, target.role.name);
      assertWithinActor(actor, target.role.permissions.map((entry) => entry.permission.code));

      const newRole = input.roleId ? await this.assignableRole(tx, input.roleId, actor) : target.role;
      const losesAdmin =
        target.isActive &&
        target.role.name === ADMINISTRATOR_ROLE &&
        (input.isActive === false || newRole.name !== ADMINISTRATOR_ROLE);
      if (losesAdmin) {
        const others = await tx.user.count({
          where: { id: { not: id }, isActive: true, role: { name: ADMINISTRATOR_ROLE } },
        });
        if (!others) throw conflict('LAST_ADMIN', 'É preciso manter ao menos um administrador ativo.');
      }
      if (email && email !== target.email && (await tx.user.findUnique({ where: { email } }))) {
        throw conflict('EMAIL_IN_USE', 'Este e-mail já está em uso.');
      }
      if (passwordHash || input.isActive === false) {
        await tx.session.updateMany({
          where: { userId: id, revokedAt: null, id: { not: auth.sessionId } },
          data: { revokedAt: new Date() },
        });
      }
      return tx.user.update({
        where: { id },
        data: {
          name: input.name,
          email,
          roleId: input.roleId,
          isActive: input.isActive,
          passwordHash,
          // Redefinir senha ou reativar também desbloqueia a conta.
          ...(passwordHash || input.isActive ? { failedLoginAttempts: 0, lockedUntil: null } : {}),
        },
        select: userSelect,
      });
    });
    await this.audit.record({
      action: 'user.updated',
      userId: actor.id,
      ip,
      targetType: 'User',
      targetId: id,
      details: { fields: Object.entries(input).filter(([, v]) => v !== undefined).map(([k]) => k) },
    });
    return user;
  }
}

@ApiTags('admin')
@ApiCookieAuth()
@RequirePermissions('user.manage')
@Controller('admin/users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list() {
    return this.users.list();
  }

  @Post()
  create(@Body() body: CreateUserDto, @CurrentUser() auth: AuthContext, @Req() request: Request) {
    return this.users.create(body, auth.user, request.ip);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateUserDto,
    @CurrentUser() auth: AuthContext,
    @Req() request: Request,
  ) {
    return this.users.update(id, body, auth, request.ip);
  }
}
