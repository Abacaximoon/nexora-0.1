import { ArrowDown, ArrowUp } from 'lucide-react';
import { IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/display';
import { Switch } from '@/components/ui/form';
import {
  ENGINE_PROVIDER_INFO,
  type EngineProviderId,
  type EngineSettings,
  type EngineSettingsUpdate,
} from '@/lib/types';
import { cn } from '@/lib/utils';

const ANIME_ONLY: EngineProviderId[] = ['anilist', 'jikan', 'kitsu'];

export function ProvidersCard({
  settings,
  busy,
  onSave,
}: {
  settings: EngineSettings;
  busy: boolean;
  onSave: (update: EngineSettingsUpdate, done: string) => void;
}) {
  const anime = [...settings.priority.anime, ...ANIME_ONLY.filter((id) => !settings.priority.anime.includes(id))];
  const others = [...new Set([...settings.priority.series, ...settings.priority.movie])];
  if (!others.length) others.push('wikidata');

  function group(title: string, ids: EngineProviderId[], kinds: ('anime' | 'series' | 'movie')[]) {
    const move = (index: number, step: -1 | 1) => {
      const target = index + step;
      if (busy || target < 0 || target >= ids.length) return;
      const next = [...ids];
      [next[index], next[target]] = [next[target]!, next[index]!];
      onSave(
        { priority: Object.fromEntries(kinds.map((kind) => [kind, next])) },
        `Ordem atualizada: ${next.map((id) => ENGINE_PROVIDER_INFO[id].name).join(', ')}.`,
      );
    };
    return (
      <div>
        <h3 className="mt-3 font-semibold">{title}</h3>
        <ol aria-label={`Ordem de consulta: ${title}`} className="divide-y divide-line">
          {ids.map((id, index) => {
            const { name } = ENGINE_PROVIDER_INFO[id];
            const enabled = settings.providers[id]?.enabled ?? false;
            return (
              <li key={id} className="flex items-center gap-2 py-1">
                <span aria-hidden className="w-5 shrink-0 text-sm text-muted tabular-nums">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <Switch
                    label={name}
                    description={enabled ? 'Ativo' : 'Desativado'}
                    checked={enabled}
                    disabled={busy}
                    onChange={(value) =>
                      onSave({ providers: { [id]: { enabled: value } } }, `${name} ${value ? 'ativado' : 'desativado'}.`)
                    }
                  />
                </div>
                {ids.length > 1 && (
                  <div className="flex shrink-0">
                    {([-1, 1] as const).map((step) => {
                      const off = busy || index + step < 0 || index + step >= ids.length;
                      const Icon = step < 0 ? ArrowUp : ArrowDown;
                      return (
                        // aria-disabled mantém o foco no botão quando o item chega à ponta.
                        <IconButton
                          key={step}
                          label={`Mover ${name} para ${step < 0 ? 'cima' : 'baixo'}`}
                          tooltip={false}
                          aria-disabled={off}
                          className={cn(off && 'opacity-40')}
                          onClick={() => move(index, step)}
                        >
                          <Icon aria-hidden className="size-4" />
                        </IconButton>
                      );
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    );
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Provedores</h2>
      <p className="mt-1 text-sm text-muted">
        A ordem define quem é consultado primeiro e quem tem prioridade quando dois trazem o mesmo campo ou imagem.
      </p>
      {group('Animes', anime, ['anime'])}
      {group('Filmes e séries', others, ['series', 'movie'])}
    </Card>
  );
}
