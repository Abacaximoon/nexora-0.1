import {
  BookOpen,
  Clapperboard,
  FileQuestion,
  Film,
  Folder,
  GraduationCap,
  Heart,
  House,
  Music,
  Palette,
  Sparkles,
  Star,
  Tv,
  Video,
  type LucideIcon,
} from 'lucide-react';
import type { Library, LibraryLayout, LibraryType, StorageStatus } from '@/lib/types';
import { LIBRARY_LAYOUTS, LIBRARY_TYPES } from '@/lib/types';

export const LIBRARY_ICONS = {
  film: { label: 'Filme', icon: Film },
  tv: { label: 'Televisão', icon: Tv },
  clapperboard: { label: 'Claquete', icon: Clapperboard },
  sparkles: { label: 'Animação', icon: Sparkles },
  palette: { label: 'Paleta', icon: Palette },
  'book-open': { label: 'Documentário', icon: BookOpen },
  video: { label: 'Vídeo', icon: Video },
  'graduation-cap': { label: 'Curso', icon: GraduationCap },
  house: { label: 'Casa', icon: House },
  heart: { label: 'Coração', icon: Heart },
  star: { label: 'Estrela', icon: Star },
  music: { label: 'Música', icon: Music },
  folder: { label: 'Pasta', icon: Folder },
} satisfies Record<string, { label: string; icon: LucideIcon }>;

const TYPE_META: Record<LibraryType, { label: string; icon: keyof typeof LIBRARY_ICONS }> = {
  MOVIE: { label: 'Filmes', icon: 'film' },
  SERIES: { label: 'Séries', icon: 'tv' },
  ANIME: { label: 'Animes', icon: 'sparkles' },
  CARTOON: { label: 'Desenhos', icon: 'palette' },
  DOCUMENTARY: { label: 'Documentários', icon: 'book-open' },
  SHOW: { label: 'Programas', icon: 'video' },
  COURSE: { label: 'Cursos', icon: 'graduation-cap' },
  PERSONAL: { label: 'Vídeos pessoais', icon: 'house' },
  MIXED: { label: 'Conteúdo misto', icon: 'folder' },
  CUSTOM: { label: 'Personalizada', icon: 'star' },
};

export const libraryTypeLabel = (type: LibraryType) => TYPE_META[type]?.label ?? type;
export const defaultIconFor = (type: LibraryType): string => TYPE_META[type]?.icon ?? 'folder';

export function libraryIcon(library: Pick<Library, 'icon' | 'type'> & { isSystem?: boolean }): LucideIcon {
  if (library.isSystem) return FileQuestion;
  const icons: Record<string, { icon: LucideIcon }> = LIBRARY_ICONS;
  return (icons[library.icon ?? ''] ?? icons[defaultIconFor(library.type)])!.icon;
}

export const TYPE_OPTIONS = LIBRARY_TYPES.map((value) => ({ value, label: libraryTypeLabel(value) }));

const LAYOUT_LABELS: Record<LibraryLayout, string> = {
  POSTER: 'Pôsteres',
  BACKDROP: 'Imagens horizontais',
  ADAPTIVE: 'Adaptável',
};
export const LAYOUT_OPTIONS = LIBRARY_LAYOUTS.map((value) => ({ value, label: LAYOUT_LABELS[value] }));

export const COVER_OPTIONS = [
  { value: '2:3', label: 'Retrato (2:3)' },
  { value: '16:9', label: 'Paisagem (16:9)' },
  { value: '1:1', label: 'Quadrada (1:1)' },
  { value: '4:3', label: 'Clássica (4:3)' },
];

export function aspectRatio(coverAspect: string | null | undefined, layout?: LibraryLayout): string {
  const match = /^(\d+)\s*[:/x]\s*(\d+)$/.exec(coverAspect ?? '');
  if (match) return `${match[1]} / ${match[2]}`;
  return layout === 'BACKDROP' ? '16 / 9' : '2 / 3';
}

export const STORAGE_STATUS: Record<StorageStatus, { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  READY: { label: 'Pronto', tone: 'success' },
  READ_ONLY: { label: 'Somente leitura', tone: 'warning' },
  MISSING: { label: 'Não encontrado', tone: 'danger' },
  UNAVAILABLE: { label: 'Indisponível', tone: 'danger' },
};
