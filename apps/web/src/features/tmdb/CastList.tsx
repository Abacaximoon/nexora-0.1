import { Avatar } from '@/components/ui/display';
import { SectionTitle } from '@/components/ui/headers';
import type { CastMember } from '@/lib/types';

const ROLES = { DIRECTOR: 'Direção', WRITER: 'Roteiro' };

export function CastList({ cast }: { cast: CastMember[] }) {
  if (!cast.length) return null;
  return (
    <section aria-label="Elenco e equipe" className="mt-10">
      <SectionTitle>Elenco e equipe</SectionTitle>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cast.map((person) => (
          // A mesma pessoa pode dirigir e atuar.
          <li key={`${person.role}-${person.id}`} className="flex min-w-0 items-center gap-3">
            <Avatar name={person.name} src={person.profileUrl} className="size-12" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold break-words">{person.name}</span>
              <span className="block text-xs break-words text-muted">
                {person.role === 'ACTOR' ? person.character : ROLES[person.role]}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
