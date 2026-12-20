import { BadRequestException } from '@nestjs/common';
import { buildUpdate } from './admin-catalog.service';

const cols = {
  displayName: { column: 'display_name', nullable: false },
  description: { column: 'description', nullable: true },
};

describe('buildUpdate', () => {
  it('só inclui campos enviados, com parâmetros a partir de $2', () => {
    expect(buildUpdate({ displayName: 'Novo', description: undefined }, cols)).toEqual({
      set: 'display_name = $2',
      values: ['Novo'],
      fields: ['displayName'],
    });
  });

  it('null limpa campo opcional', () => {
    expect(buildUpdate({ description: null }, cols).set).toBe('description = $2');
  });

  it('recusa null em campo obrigatório', () => {
    expect(() => buildUpdate({ displayName: null }, cols)).toThrow(BadRequestException);
  });

  it('ignora campos desconhecidos (nunca vira SQL)', () => {
    expect(buildUpdate({ 'status = $1; --': 'x' }, cols).fields).toEqual([]);
  });
});
