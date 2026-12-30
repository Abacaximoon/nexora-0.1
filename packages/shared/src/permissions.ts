export const PERMISSIONS = {
  'admin.access': 'Acessar a área administrativa',
  'admin.overview': 'Ver a visão geral do servidor',
  'settings.manage': 'Gerenciar configurações',
  'library.view': 'Ver bibliotecas',
  'library.manage': 'Gerenciar bibliotecas',
  'storage.manage': 'Gerenciar armazenamento',
  'media.upload': 'Enviar mídia',
  'media.download': 'Baixar mídia',
  'media.edit_metadata': 'Editar metadados',
  'media.delete': 'Excluir mídia',
  'user.manage': 'Gerenciar usuários',
  'role.manage': 'Gerenciar papéis',
  'session.manage': 'Gerenciar sessões',
  'playback.watch': 'Assistir',
  'playback.transcode': 'Usar transcodificação',
  'room.create': 'Criar salas de exibição',
  'backup.manage': 'Gerenciar backups',
  'logs.view': 'Ver logs',
} as const;

export type PermissionCode = keyof typeof PERMISSIONS;

export const PERMISSION_CODES = Object.keys(PERMISSIONS) as PermissionCode[];

export const ADMINISTRATOR_ROLE = 'Administrator';

export interface DefaultRole {
  name: string;
  description: string;
  permissions: readonly PermissionCode[];
}

export const DEFAULT_ROLES: readonly DefaultRole[] = [
  { name: ADMINISTRATOR_ROLE, description: 'Acesso total', permissions: PERMISSION_CODES },
  {
    name: 'Content Manager',
    description: 'Gerencia o acervo',
    permissions: [
      'library.view',
      'library.manage',
      'storage.manage',
      'media.upload',
      'media.edit_metadata',
      'media.delete',
      'playback.watch',
      'playback.transcode',
    ],
  },
  {
    name: 'User',
    description: 'Usuário padrão',
    permissions: ['library.view', 'playback.watch', 'media.upload', 'media.download'],
  },
  { name: 'Guest', description: 'Convidado', permissions: ['library.view', 'playback.watch'] },
  { name: 'Kids', description: 'Só vê as bibliotecas liberadas para este papel; não filtra por classificação indicativa', permissions: ['library.view', 'playback.watch'] },
];
