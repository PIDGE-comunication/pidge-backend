import { Papel } from '@prisma/client';

import { permissoesDe } from './permissoes';

/**
 * Cada expectativa abaixo é uma linha da matriz da seção 7 da especificação.
 * Se a matriz mudar lá, este teste é o que quebra primeiro.
 */
describe('Permissões efetivas (seção 7)', () => {
  it('SUPER_ADMIN administra tudo, mas não usa agenda', () => {
    const p = permissoesDe(Papel.SUPER_ADMIN);

    expect(p.gerenciarContas).toBe(true);
    expect(p.importarAlunos).toBe(true);
    expect(p.gerenciarCursos).toBe(true);
    expect(p.aprovarAutorizacao).toBe(true);
    expect(p.editarComunicadoDeTerceiro).toBe(true);
    expect(p.autorizarConvivencia).toBe(true);
    expect(p.verAuditoria).toBe(true);
    expect(p.verParticipantes).toBe('todos');
    expect(p.marcarAgenda).toBe(false);
    expect(p.dispensarObrigatorio).toBe(false);
  });

  it('ADMIN publica direto e vê participantes só dos comunicados dele', () => {
    const p = permissoesDe(Papel.ADMIN);

    expect(p.criarComunicado).toBe(true);
    expect(p.publicarDireto).toBe(true);
    expect(p.solicitarAutorizacao).toBe(false);
    expect(p.verComunicados).toBe('todos');
    expect(p.verParticipantes).toBe('proprios');
    expect(p.gerenciarContas).toBe(false);
    expect(p.editarComunicadoDeTerceiro).toBe(false);
    expect(p.verAuditoria).toBe(false);
  });

  it('GREMIO cria mas não publica direto: precisa solicitar autorização', () => {
    const p = permissoesDe(Papel.GREMIO);

    expect(p.criarComunicado).toBe(true);
    expect(p.publicarDireto).toBe(false);
    expect(p.solicitarAutorizacao).toBe(true);
    expect(p.aprovarAutorizacao).toBe(false);
    expect(p.verComunicados).toBe('todos');
    expect(p.verParticipantes).toBe('proprios');
  });

  it('ALUNO só usa agenda e enxerga apenas os comunicados do seu segmento', () => {
    const p = permissoesDe(Papel.ALUNO);

    expect(p.marcarAgenda).toBe(true);
    expect(p.dispensarObrigatorio).toBe(true);
    expect(p.verComunicados).toBe('proprios');
    expect(p.verParticipantes).toBe('nenhum');
    expect(p.criarComunicado).toBe(false);
    expect(p.gerenciarContas).toBe(false);
    expect(p.verAuditoria).toBe(false);
  });

  it('apenas SUPER_ADMIN aprova autorização e autoriza convivência', () => {
    const papeis = [Papel.SUPER_ADMIN, Papel.ADMIN, Papel.GREMIO, Papel.ALUNO];

    const aprovadores = papeis.filter((p) => permissoesDe(p).aprovarAutorizacao);
    const convivencia = papeis.filter(
      (p) => permissoesDe(p).autorizarConvivencia,
    );

    expect(aprovadores).toEqual([Papel.SUPER_ADMIN]);
    expect(convivencia).toEqual([Papel.SUPER_ADMIN]);
  });

  it('nenhum papel de gestão marca agenda ou dispensa obrigatório', () => {
    for (const papel of [Papel.SUPER_ADMIN, Papel.ADMIN, Papel.GREMIO]) {
      expect(permissoesDe(papel).marcarAgenda).toBe(false);
      expect(permissoesDe(papel).dispensarObrigatorio).toBe(false);
    }
  });

  it('cobre os quatro papéis', () => {
    for (const papel of Object.values(Papel)) {
      expect(permissoesDe(papel)).toBeDefined();
    }
  });
});
