import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextEpisode, PlaybackInfo } from '@/lib/types';
import { Player } from './Player';
import { availableShortcuts } from './shortcuts';

/** Reprodução sintética; o jsdom não decodifica vídeo. */
const playback: PlaybackInfo = {
  method: 'DIRECT_PLAY',
  fileId: 'f',
  streamUrl: '/api/stream/files/f',
  container: 'mp4',
  mimeType: 'video/mp4',
  durationSeconds: 100,
  title: 'Série de teste',
  subtitle: 'S01E01',
  audioTracks: [],
  subtitleTracks: [],
  chapters: [],
  resume: null,
  nextEpisode: null,
};
const next: NextEpisode = {
  id: 'e2',
  title: 'Segundo',
  seasonNumber: 1,
  number: 2,
  durationSeconds: 1500,
  runtimeMinutes: null,
  progress: null,
};

let narrow = false;
const play = vi.fn(() => Promise.resolve());

beforeEach(() => {
  narrow = false;
  play.mockClear();
  vi.stubGlobal('matchMedia', () => ({ matches: narrow, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);
});
afterEach(() => {
  // Desmonta antes de restaurar os métodos de mídia simulados.
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(nextEpisode: NextEpisode | null = null) {
  const onNext = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Player
          playableType="EPISODE"
          playableId="e1"
          playback={playback}
          version={undefined}
          backTo="/media/s"
          nextEpisode={nextEpisode}
          stageRef={createRef<HTMLDivElement>()}
          autostart={false}
          onNext={onNext}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onNext, video: document.querySelector('video')! };
}

const start = () => fireEvent.click(screen.getByRole('button', { name: 'Assistir' }));

describe('Player', () => {
  it('conta até o próximo episódio informado pelo servidor', () => {
    vi.useFakeTimers();
    const { onNext, video } = setup(next);
    start();
    fireEvent.ended(video);
    expect(screen.getByText('S01E02 · Segundo')).toBeInTheDocument();
    expect(screen.getByText('25 min')).toBeInTheDocument();
    expect(screen.getByText('Começa em 10s')).toBeInTheDocument();
    for (let second = 0; second < 10; second += 1) act(() => void vi.advanceTimersByTime(1000));
    expect(onNext).toHaveBeenCalledWith(next);
  });

  it('em erro de rede permite tentar várias vezes, sem voltar à tela inicial', async () => {
    const { video } = setup();
    start();
    video.setAttribute('src', playback.streamUrl);
    Object.defineProperty(video, 'error', { configurable: true, get: () => ({ code: 2 }) });
    for (let attempt = 0; attempt < 5; attempt += 1) {
      fireEvent.error(video);
      expect(await screen.findByText('Sem conexão com o servidor.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
      video.setAttribute('src', playback.streamUrl);
      play.mockClear();
      fireEvent.loadedMetadata(video);
      expect(play).toHaveBeenCalled();
      expect(screen.queryByRole('button', { name: 'Assistir' })).not.toBeInTheDocument();
    }
  });

  it('controles ocultos ficam inertes e voltam com o teclado', () => {
    vi.useFakeTimers();
    const { video } = setup();
    start();
    fireEvent.play(video);
    act(() => void vi.advanceTimersByTime(4000));
    const bar = screen.getByLabelText('Posição do vídeo').closest('.ui-player-bar')!;
    expect(bar).toHaveAttribute('inert');
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(bar).not.toHaveAttribute('inert');
  });

  it('em tela estreita concentra opções em "Mais" e oculta a barra sob o painel', () => {
    narrow = true;
    setup();
    start();
    expect(screen.queryByRole('button', { name: 'Configurações do player' })).not.toBeInTheDocument();
    const more = screen.getByRole('button', { name: 'Mais opções' });
    more.focus();
    fireEvent.click(more);
    expect(screen.getByRole('dialog', { name: 'Mais opções' })).toBeInTheDocument();
    expect(more.closest('.ui-player-bar')).toHaveAttribute('inert');
    fireEvent.click(screen.getByRole('button', { name: 'Atalhos de teclado' }));
    expect(screen.getByRole('dialog', { name: 'Atalhos de teclado' })).not.toHaveTextContent('Picture-in-Picture');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(more).toHaveFocus();
  });

  it('a ajuda só lista o que está disponível', () => {
    const keys = availableShortcuts({ fullscreen: false, pip: false, captions: false }).map(([key]) => key);
    expect(keys).not.toContain('F');
    expect(keys).not.toContain('P');
    expect(keys).not.toContain('C');
    expect(keys).toContain('M');
  });
});
