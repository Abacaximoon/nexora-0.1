// Executa backup.sh e restore.sh em um sh, com um "docker" falso que só registra as chamadas.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';

const SH = process.platform === 'win32' ? 'C:\\Program Files\\Git\\usr\\bin\\sh.exe' : '/bin/sh';
const skip = !existsSync(SH) && 'sem sh nesta máquina';

const fakeDocker = `#!/bin/sh
echo "$*" >> "$CALLS"
if [ -n "$FAIL" ]; then case "$*" in *"$FAIL"*) exit 1 ;; esac; fi
[ -f "$DBS" ] || echo nexora > "$DBS"
all="$*"
last=""
for arg in "$@"; do last="$arg"; done
remove() { grep -vx "$1" "$DBS" > "$DBS.tmp"; mv "$DBS.tmp" "$DBS"; }
case "$all" in
  *"SELECT datname"*) cat "$DBS" ;;
  *createdb*) echo "$last" >> "$DBS" ;;
  *dropdb*) remove "$last" ;;
  *"ALTER DATABASE"*)
    pair="\${all#*ALTER DATABASE }"
    remove "\${pair%% *}"
    echo "\${pair##* }" >> "$DBS" ;;
esac
if [ -n "$FAIL_AFTER" ]; then case "$all" in *"$FAIL_AFTER"*) exit 1 ;; esac; fi
case "$*" in
  *"config --services"*) if [ -n "$SINGLE" ]; then echo nexora; else printf 'nexora\\nnexora-worker\\npostgres\\nredis\\n'; fi ;;
  *"nexora-ctl estado"*) echo ativo ;;
  *"ps --status running"*) { [ -z "$ONEOFF" ] && grep -q 'compose stop' "$CALLS"; } || printf 'nexora\\nnexora-worker\\n'; echo postgres ;;
  *package.json*) echo "\${INSTALLED:-0.4.0}" ;;
  *pg_dump*) echo banco ;;
  *FLUSHALL*) echo OK ;;
  *"-cf /copia/"*)
    folder=""
    for arg in "$@"; do case "$arg" in *:/copia) folder="\${arg%:/copia}" ;; esac; done
    name="\${all#*-cf /copia/}"
    echo arquivos > "$folder/\${name%% *}" ;;
esac
`;

function project(run) {
  const root = mkdtempSync(join(tmpdir(), 'nexora-backup-'));
  try {
    mkdirSync(join(root, 'scripts'));
    mkdirSync(join(root, 'bin'));
    for (const file of ['backup.sh', 'restore.sh', 'instalacao.sh']) {
      const text = readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
      writeFileSync(join(root, 'scripts', file), text);
    }
    writeFileSync(join(root, 'bin', 'docker'), fakeDocker, { mode: 0o755 });
    writeFileSync(join(root, '.env'), 'X=1\n');
    const calls = join(root, 'calls').replaceAll('\\', '/');
    const databases = () => readFileSync(join(root, 'dbs'), 'utf8').split('\n').filter(Boolean).sort();
    let single = '';
    const useSingle = () => (single = '1');
    const exec = (script, args = [], fail = '', oneoff = '', after = '', installed = '') => {
      rmSync(calls, { force: true });
      const result = spawnSync(SH, [`scripts/${script}`, ...args], {
        cwd: root,
        encoding: 'utf8',
        input: '',
        env: {
          ...process.env,
          PATH: [join(root, 'bin'), dirname(SH), process.env.PATH].join(delimiter),
          CALLS: calls,
          FAIL: fail,
          ONEOFF: oneoff,
          FAIL_AFTER: after,
          INSTALLED: installed,
          SINGLE: single,
          DBS: join(root, 'dbs').replaceAll('\\', '/'),
        },
      });
      return { ...result, calls: existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean) : [] };
    };
    const backups = () => readdirSync(join(root, 'data', 'backups')).filter((name) => name !== 'antes-de-restaurar');
    const copy = () => join(root, 'data', 'backups', backups()[0]);
    run({ root, exec, backups, copy, databases, useSingle });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const position = (calls, part) => calls.findIndex((call) => call.includes(part));

test('copia banco, arquivos e .env e religa o que parou', { skip }, () => {
  project(({ exec, copy }) => {
    const result = exec('backup.sh');
    assert.equal(result.status, 0, result.stderr);
    for (const file of ['banco.dump', 'arquivos.tar', 'env', 'info.txt', 'SHA256SUMS']) {
      assert.ok(existsSync(join(copy(), file)), file);
    }
    assert.ok(!existsSync(join(copy(), 'midia.tar')));
    assert.ok(position(result.calls, 'compose stop nexora nexora-worker') < position(result.calls, 'pg_dump'));
    assert.equal(result.calls.at(-1), 'compose start nexora nexora-worker');
    assert.match(result.stdout, /vídeos NÃO foram copiados/);
  });
});

test('falha no meio não deixa cópia e religa os serviços', { skip }, () => {
  project(({ exec, backups }) => {
    const result = exec('backup.sh', [], 'pg_dump');
    assert.notEqual(result.status, 0);
    assert.deepEqual(backups(), []);
    assert.equal(result.calls.at(-1), 'compose start nexora nexora-worker');
  });
});

/** Posição de uma chamada que precisa existir. */
const at = (calls, part) => {
  const index = position(calls, part);
  assert.notEqual(index, -1, `faltou a chamada: ${part}`);
  return index;
};

test('se o Docker não informa os serviços, a cópia não segue', { skip }, () => {
  project(({ exec, backups }) => {
    const result = exec('backup.sh', [], 'ps --status');
    assert.notEqual(result.status, 0);
    assert.equal(position(result.calls, 'pg_dump'), -1);
    assert.deepEqual(backups(), []);
  });
});

test('destino dentro do projeto e fora de data/ é recusado', { skip }, () => {
  project(({ exec }) => {
    const result = exec('backup.sh', ['copias']);
    assert.notEqual(result.status, 0);
    assert.deepEqual(result.calls, []);
  });
});

test('restaurar sem confirmação não para nada', { skip }, () => {
  project(({ exec, copy }) => {
    exec('backup.sh');
    const result = exec('restore.sh', [copy()]);
    assert.notEqual(result.status, 0);
    assert.equal(position(result.calls, 'compose stop'), -1);
  });
});

test('arquivo alterado ou sem conferência é recusado antes de qualquer chamada', { skip }, () => {
  project(({ exec, copy }) => {
    exec('backup.sh');
    const sums = join(copy(), 'SHA256SUMS');
    const complete = readFileSync(sums, 'utf8');
    writeFileSync(sums, complete.split('\n').filter((line) => !line.includes('arquivos.tar')).join('\n'));
    assert.deepEqual(exec('restore.sh', ['--sim', copy()]).calls, []);
    writeFileSync(sums, complete);
    writeFileSync(join(copy(), 'midia.tar'), 'estranho');
    assert.deepEqual(exec('restore.sh', ['--sim', copy()]).calls, []);
    rmSync(join(copy(), 'midia.tar'));
    writeFileSync(join(copy(), 'banco.dump'), 'outro');
    assert.deepEqual(exec('restore.sh', ['--sim', copy()]).calls, []);
  });
});

test('restaura: guarda o estado atual, prepara ao lado, troca e só então descarta', { skip }, () => {
  project(({ exec, copy }) => {
    exec('backup.sh');
    const result = exec('restore.sh', ['--sim', copy()]);
    assert.equal(result.status, 0, result.stderr);
    const { calls } = result;
    assert.ok(at(calls, 'pg_dump') < at(calls, 'pg_restore'));
    assert.ok(at(calls, 'pg_restore') < at(calls, 'DELETE FROM "Session"'));
    assert.ok(at(calls, '--strip-components=1') < at(calls, 'RENAME TO nexora_anterior'));
    assert.ok(at(calls, 'FLUSHALL') < at(calls, '--wait nexora nexora-worker'));
    assert.equal(position(calls, 'compose stop postgres'), -1);
    assert.ok(at(calls, '--wait nexora nexora-worker') < at(calls, 'RENAME TO nexora_descartar'));
    assert.equal(position(calls, 'compose start'), -1, 'o backup de segurança não religa no meio');
  });
});

test('um contêiner avulso não faz a restauração religar o Nexora no meio', { skip }, () => {
  project(({ exec, copy }) => {
    exec('backup.sh');
    const result = exec('restore.sh', ['--sim', copy()], '', 'sim');
    assert.equal(result.status, 0, result.stderr);
    assert.equal(position(result.calls, 'compose start'), -1);
  });
});

for (const [name, fail, after] of [
  ['importar o banco', 'pg_restore'],
  ['extrair os arquivos', '--strip-components=1'],
  ['trocar o banco', 'ALTER DATABASE nexora_restaura'],
  ['receber a resposta da troca', '', 'ALTER DATABASE nexora RENAME'],
]) {
  test(`falha ao ${name} mantém o que estava em uso e religa`, { skip }, () => {
    project(({ exec, copy, databases }) => {
      exec('backup.sh');
      const result = exec('restore.sh', ['--sim', copy()], fail, '', after);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /anteriores continuam valendo/);
      assert.equal(result.calls.at(-1), 'compose start nexora nexora-worker');
      assert.deepEqual(databases(), ['nexora']);
    });
  });
}

test('se o Nexora não sobe, nada é desfeito sozinho e a nova restauração é recusada', { skip }, () => {
  project(({ exec, copy, databases }) => {
    exec('backup.sh');
    const failed = exec('restore.sh', ['--sim', copy()], '--wait nexora nexora-worker');
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /--desfazer/);
    assert.deepEqual(databases(), ['nexora', 'nexora_anterior']);

    const again = exec('restore.sh', ['--sim', copy()]);
    assert.notEqual(again.status, 0);
    assert.match(again.stderr, /pendente/);
    assert.equal(position(again.calls, 'compose stop'), -1);
    assert.equal(position(again.calls, 'rm -rf'), -1);

    const undone = exec('restore.sh', ['--desfazer']);
    assert.equal(undone.status, 0, undone.stderr);
    at(undone.calls, 'FLUSHALL');
    assert.deepEqual(databases(), ['nexora']);
  });
});

test('--concluir mantém o restaurado e descarta o anterior', { skip }, () => {
  project(({ exec, copy, databases }) => {
    exec('backup.sh');
    exec('restore.sh', ['--sim', copy()], '--wait nexora nexora-worker');
    const result = exec('restore.sh', ['--concluir']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(databases(), ['nexora']);
    assert.notEqual(exec('restore.sh', ['--desfazer']).status, 0);
  });
});

test('--desfazer avisa que os dados voltaram mesmo se o app não sobe', { skip }, () => {
  project(({ exec, copy, databases }) => {
    exec('backup.sh');
    exec('restore.sh', ['--sim', copy()], '--wait nexora nexora-worker');
    const result = exec('restore.sh', ['--desfazer'], '--wait nexora nexora-worker');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /O estado anterior voltou, mas o Nexora não subiu/);
    assert.deepEqual(databases(), ['nexora']);
  });
});

test('--concluir é recusado se a troca não terminou', { skip }, () => {
  project(({ exec, copy, databases }) => {
    exec('backup.sh');
    exec('restore.sh', ['--sim', copy()], '--wait nexora nexora-worker');
    const unfinished = exec('restore.sh', ['--concluir'], '.restaurar-trocando');
    assert.notEqual(unfinished.status, 0);
    assert.match(unfinished.stderr, /--desfazer/);
    assert.deepEqual(databases(), ['nexora', 'nexora_anterior']);
  });
});

test('se não dá para desfazer, o anterior fica guardado', { skip }, () => {
  project(({ exec, copy, databases }) => {
    exec('backup.sh');
    const result = exec('restore.sh', ['--sim', copy()], 'FLUSHALL');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /não consegui desfazer|anteriores continuam/);
    assert.equal(databases().includes('nexora'), true);
  });
});

test('pastas: a volta pode ser interrompida e repetida, e bloqueia o --concluir', { skip }, () => {
  const source = readFileSync(new URL('restore.sh', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const root = mkdtempSync(join(tmpdir(), 'nexora-pastas-'));
  const unix = root.replaceAll('\\', '/');
  const snippet = (name) =>
    source.match(new RegExp(`^${name}='([^']*)'$`, 'm'))[1].replace(/\/(config|uploads)\b/g, `${unix}/$1`);
  const run = (script) =>
    spawnSync(SH, ['-c', script], {
      encoding: 'utf8',
      env: { ...process.env, PATH: [dirname(SH), process.env.PATH].join(delimiter) },
    });
  try {
    // Estado de uma troca completa: o anterior guardado, o restaurado no lugar.
    for (const dir of ['config', 'uploads']) {
      for (const sub of ['.restaurar-antigo', '.restaurar-novo']) mkdirSync(join(root, dir, sub), { recursive: true });
      writeFileSync(join(root, dir, '.restaurar-antigo', 'anterior'), 'a');
      writeFileSync(join(root, dir, '.restaurar-trocando'), '');
      writeFileSync(join(root, dir, 'restaurado'), 'r');
    }
    assert.equal(run(snippet('swapped')).status, 0);

    // A volta morre antes de apagar o primeiro arquivo.
    const interrupted = run(`find() { exit 1; }\n${snippet('undo_files')}`);
    assert.notEqual(interrupted.status, 0);
    assert.notEqual(run(snippet('swapped')).status, 0, '--concluir precisa ser recusado');

    for (let time = 0; time < 2; time += 1) {
      const result = run(snippet('undo_files'));
      assert.equal(result.status, 0, result.stderr);
      for (const dir of ['config', 'uploads']) {
        assert.equal(readFileSync(join(root, dir, 'anterior'), 'utf8'), 'a');
        assert.equal(existsSync(join(root, dir, 'restaurado')), false);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('uma beta conta como anterior à versão final, e não o contrário', { skip }, () => {
  for (const [saved, installed, accepted] of [
    ['0.4.0-beta.1', '0.4.0', true],
    ['0.4.0-beta.1', '0.4.0-beta.2', true],
    ['0.3.0', '0.4.0-beta.1', true],
    ['0.4.0', '0.4.0-beta.1', false],
    ['0.4.0-beta.2', '0.4.0-beta.1', false],
  ]) {
    project(({ exec, copy }) => {
      exec('backup.sh');
      const folder = copy();
      writeFileSync(join(folder, 'info.txt'), `versao=${saved}\nmidia=nao\n`);
      spawnSync(SH, ['-c', 'sha256sum banco.dump arquivos.tar env info.txt > SHA256SUMS'], {
        cwd: folder,
        env: { ...process.env, PATH: [dirname(SH), process.env.PATH].join(delimiter) },
      });
      const result = exec('restore.sh', ['--sim', folder], '', '', '', installed);
      assert.equal(result.status === 0, accepted, `${saved} em ${installed}: ${result.stderr}`);
    });
  }
});

test('contêiner único: pausa só o app, mantém o banco e retoma', { skip }, () => {
  project(({ exec, copy, useSingle, databases }) => {
    useSingle();
    const backup = exec('backup.sh');
    assert.equal(backup.status, 0, backup.stderr);
    assert.ok(at(backup.calls, 'nexora-ctl pausar') < at(backup.calls, 'exec -T nexora pg_dump'));
    assert.ok(at(backup.calls, 'pg_dump') < at(backup.calls, 'nexora-ctl retomar'));

    const restore = exec('restore.sh', ['--sim', copy()]);
    assert.equal(restore.status, 0, restore.stderr);
    const { calls } = restore;
    assert.ok(at(calls, 'nexora-ctl pausar') < at(calls, 'pg_restore'));
    assert.ok(at(calls, 'redis-cli FLUSHALL') < at(calls, 'nexora-ctl retomar'));
    for (const old of ['postgres redis', 'nexora-worker', 'compose stop']) assert.equal(position(calls, old), -1, old);
    assert.deepEqual(databases(), ['nexora']);
  });
});

test('contêiner único: falha na restauração retoma com o que estava em uso', { skip }, () => {
  project(({ exec, copy, useSingle, databases }) => {
    useSingle();
    exec('backup.sh');
    const result = exec('restore.sh', ['--sim', copy()], 'pg_restore');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /anteriores continuam valendo/);
    assert.match(result.calls.at(-1), /nexora-ctl retomar/);
    assert.deepEqual(databases(), ['nexora']);
  });
});

test('cópia de versão mais nova é recusada', { skip }, () => {
  project(({ exec, copy }) => {
    exec('backup.sh');
    const folder = copy();
    writeFileSync(join(folder, 'info.txt'), 'versao=9.0.0\nmidia=nao\n');
    spawnSync(SH, ['-c', 'sha256sum banco.dump arquivos.tar env info.txt > SHA256SUMS'], {
      cwd: folder,
      env: { ...process.env, PATH: [dirname(SH), process.env.PATH].join(delimiter) },
    });
    const result = exec('restore.sh', ['--sim', folder]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Atualize o Nexora/);
    assert.equal(position(result.calls, 'compose stop'), -1);
  });
});
